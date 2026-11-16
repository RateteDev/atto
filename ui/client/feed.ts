/** 場から届く出来事。投稿の本文は含まず、受け取った画面が読み直す。 */
export type Frame =
  | { type: "post"; seq: number; thread_id: string; author: string }
  | { type: "edit"; seq: number; thread_id: string }
  | { type: "thread"; id: string; state: string }
  | { type: "read"; thread_id: string }
  | { type: "participants" }
  | { type: "requests" }
  | { type: "integrations" };

const FIRST_RETRY_MILLISECONDS = 1000;
const LONGEST_RETRY_MILLISECONDS = 30_000;
const PING_MILLISECONDS = 30_000;
/** これだけ何も届かなければ、繋がって見えても切れているとみなす。pingの返事を2回分待つ長さである。 */
const SILENCE_MILLISECONDS = 70_000;
/** 画面へ戻ったときに、繋がりが生きているかを確かめるpingの返事を待つ時間。 */
const PROBE_MILLISECONDS = 4000;

const listeners = new Set<(f: Frame) => void>();
const syncListeners = new Set<() => void>();
let link: { ws: WebSocket; lose: () => void; heard: number } | undefined;
let active = false;
let retry: number | undefined;
let delay = FIRST_RETRY_MILLISECONDS;
/** 繋がりが切れていた間の出来事は届かない。繋ぎ直せたら、画面に読み直させる。 */
let missed = false;

export function onFrame(listener: (f: Frame) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * 出来事を取りこぼしたかもしれないときに呼ぶ処理。画面は、一覧と開いているスレッドを読み直す。
 * アプリを背面に置くとOSが繋がりごと止めるので、戻ったときと繋ぎ直せたときに呼ぶ。
 */
export function onSync(listener: () => void): () => void {
  syncListeners.add(listener);
  return () => syncListeners.delete(listener);
}

function sync(): void {
  for (const l of syncListeners) l();
}

function connect(): void {
  window.clearTimeout(retry);
  retry = undefined;
  if (!active || link) return;
  const ws = new WebSocket(`${location.origin.replace(/^http/, "ws")}/api/feed`);
  const self = { ws, lose, heard: Date.now() };
  link = self;
  const ping = window.setInterval(() => {
    if (Date.now() - self.heard > SILENCE_MILLISECONDS) lose();
    else if (ws.readyState === 1) ws.send("ping");
  }, PING_MILLISECONDS);
  /** 切れた繋がりは閉じ終わるのを待たずに捨てる。相手に届かなくなった繋がりは、閉じ終わるまでに長くかかるためである。 */
  function lose(): void {
    if (link !== self) return;
    link = undefined;
    window.clearInterval(ping);
    ws.onopen = ws.onmessage = ws.onclose = null;
    ws.close();
    missed = true;
    if (!active) return;
    retry = window.setTimeout(connect, delay);
    delay = Math.min(delay * 2, LONGEST_RETRY_MILLISECONDS);
  }
  ws.onopen = () => {
    delay = FIRST_RETRY_MILLISECONDS;
    if (!missed) return;
    missed = false;
    sync();
  };
  ws.onmessage = (e) => {
    self.heard = Date.now();
    if (e.data === "pong") return;
    const f = JSON.parse(e.data) as Frame;
    for (const l of listeners) l(f);
  };
  ws.onclose = lose;
}

/**
 * 画面へ戻ったときと、回線が戻ったとき。繋がりが無ければ待たずに繋ぎ直し、あれば読み直させたうえで、生きているかを確かめる。
 * 背面にいた間は、繋がって見えても出来事が届いていないことがあるためである。
 */
function wake(): void {
  if (!active) return;
  const current = link;
  if (!current) {
    delay = FIRST_RETRY_MILLISECONDS;
    connect();
    return;
  }
  if (current.ws.readyState !== 1) return;
  sync();
  const asked = Date.now();
  current.ws.send("ping");
  window.setTimeout(() => {
    if (current.heard < asked) current.lose();
  }, PROBE_MILLISECONDS);
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") wake();
});
window.addEventListener("online", wake);

export function connectFeed(): void {
  active = true;
  connect();
}

export function closeFeed(): void {
  active = false;
  window.clearTimeout(retry);
  link?.lose();
  missed = false;
}
