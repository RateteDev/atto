/** 場から届く出来事。投稿の本文は含まず、受け取った画面が読み直す。 */
export type Frame =
  | { type: "post"; seq: number; thread_id: string; author: string }
  | { type: "thread"; id: string; state: string }
  | { type: "read"; thread_id: string }
  | { type: "participants" }
  | { type: "requests" }
  | { type: "integrations" };

const listeners = new Set<(f: Frame) => void>();
let socket: WebSocket | undefined;
let active = false;

export function onFrame(listener: (f: Frame) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function connectFeed(delay = 1000): void {
  active = true;
  if (socket) return;
  const ws = new WebSocket(`${location.origin.replace(/^http/, "ws")}/api/feed`);
  socket = ws;
  const ping = setInterval(() => ws.readyState === 1 && ws.send("ping"), 30_000);
  ws.onmessage = (e) => {
    if (e.data === "pong") return;
    const f = JSON.parse(e.data) as Frame;
    for (const l of listeners) l(f);
  };
  ws.onclose = () => {
    clearInterval(ping);
    socket = undefined;
    if (active) setTimeout(() => active && connectFeed(Math.min(delay * 2, 30_000)), delay);
  };
}

export function closeFeed(): void {
  active = false;
  socket?.close();
}
