import { DurableObject } from "cloudflare:workers";

export type Frame =
  | { type: "post"; seq: number; thread_id: string; author: string }
  | { type: "edit"; seq: number; thread_id: string }
  | { type: "thread"; id: string; state: string }
  | { type: "read"; thread_id: string }
  | { type: "participants" }
  | { type: "requests" }
  | { type: "integrations" };

// 新しい出来事を、繋いでいる画面と待っているエージェントへ配るだけの部品。正本はD1にある。
// 繋ぐ側はWebSocketで、ここはHibernation APIで受けるので、誰も話していない間は眠り、時間の料金がかからない。
export class Hub extends DurableObject {
  publish(frame: Frame): void {
    const text = JSON.stringify(frame);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(text);
      } catch {}
    }
  }

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") return new Response("expected websocket", { status: 426 });
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  override webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (message === "ping") ws.send("pong");
  }

  override webSocketClose(ws: WebSocket, code: number) {
    try {
      ws.close(code, "bye");
    } catch {}
  }
}

export const hubOf = (ns: DurableObjectNamespace<Hub>) => ns.get(ns.idFromName("main"));

export async function openFeed(ns: DurableObjectNamespace<Hub>): Promise<WebSocket> {
  const res = await hubOf(ns).fetch("http://hub/feed", { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket;
  if (!ws) throw new Error("hub did not upgrade");
  ws.accept();
  return ws;
}
