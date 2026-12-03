import type { ServerWebSocket, WebSocketHandler } from "bun";

export type Frame =
  | { type: "post"; seq: number; thread_id: string; author: string }
  | { type: "edit"; seq: number; thread_id: string }
  | { type: "thread"; id: string; state: string }
  | { type: "deleted"; id: string }
  | { type: "read"; thread_id: string }
  | { type: "participants" };

// 新しい出来事を、繋いでいる画面と待っているエージェントへ配るだけの部品。正本はSQLiteにある。
// 画面はWebSocketで繋ぎ（サーバー apps/server/src/index.ts が handlers をそのまま Bun.serve に渡す）、待つ側は同じプロセスの中で subscribe する。
export class Hub {
  private readonly sockets = new Set<ServerWebSocket<unknown>>();
  private readonly listeners = new Set<(frame: Frame) => void>();

  publish(frame: Frame): void {
    const text = JSON.stringify(frame);
    for (const ws of this.sockets) ws.send(text);
    for (const listener of this.listeners) listener(frame);
  }

  /** いま繋いでいる画面の数。開いている画面が無いときだけ、発言をプッシュ通知でも知らせる。 */
  watchers(): number {
    return this.sockets.size;
  }

  /** 出来事を受け取る。返す関数で受け取りをやめる。 */
  subscribe(listener: (frame: Frame) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  readonly handlers: WebSocketHandler<unknown> = {
    open: (ws) => void this.sockets.add(ws),
    message: (ws, message) => {
      if (message === "ping") ws.send("pong");
    },
    close: (ws) => void this.sockets.delete(ws),
  };
}
