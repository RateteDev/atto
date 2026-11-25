import * as db from "./db";
import { type Hub, openFeed } from "./hub";

/** 待った結果。呼ばれた場所だけを返し、本文は含めない。中身は read_thread でスレッドの流れごと読ませる。cursor は次に待つときの after である。 */
export function eventsOf(mentions: db.Mention[], after: number) {
  const cursor = mentions.length > 0 ? mentions[mentions.length - 1].seq : after;
  return { cursor, mentions: mentions.map((m) => ({ thread: m.thread_id, seq: m.seq })) };
}

export type WaitEnv = { DB: D1Database; HUB: DurableObjectNamespace<Hub> };

// 自分を@で呼ぶ新しい投稿が来るまで待つ。先に配信へ繋いでから確かめるので、その間の投稿を取りこぼさない。
// MCPの待つ道具と、HTTPのロングポーリング（GET /api/events）の両方がこれを使う。
// onTick は20秒ごとに呼ばれ、MCPの進捗通知を送って、クライアントの時間切れと途中の経路の切断を防ぐ。
export async function waitForEvents(
  env: WaitEnv,
  me: string,
  after: number,
  threadId: string | undefined,
  timeoutMs: number,
  onTick?: (elapsedMs: number) => Promise<void>,
  signal?: AbortSignal,
): Promise<db.Mention[]> {
  const ws = await openFeed(env.HUB);
  const started = Date.now();
  try {
    for (;;) {
      const found = await db.mentionsFor(env.DB, me, after, threadId);
      if (found.length > 0) return found;
      const left = timeoutMs - (Date.now() - started);
      if (left <= 0 || signal?.aborted) return [];
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          ws.removeEventListener("message", onMessage);
          signal?.removeEventListener("abort", done);
          resolve();
        };
        const onMessage = (e: MessageEvent) => {
          const f = JSON.parse(String(e.data));
          if (f.type === "post" && f.author !== me) done();
        };
        const timer = setTimeout(done, Math.min(left, 20_000));
        ws.addEventListener("message", onMessage);
        signal?.addEventListener("abort", done);
      });
      if (onTick && Date.now() - started < timeoutMs) await onTick(Date.now() - started);
    }
  } finally {
    try {
      ws.close(1000, "done");
    } catch {}
  }
}
