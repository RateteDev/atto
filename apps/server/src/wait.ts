import type { Database } from "bun:sqlite";
import { sha256 } from "@itoguchi/shared/access-key";
import { randomToken } from "./auth";
import * as db from "./db";
import type { Hub } from "./hub";
import { log } from "./log";

export type WaitEnv = { DB: Database; HUB: Hub };

/** 繋いだまま何も送らないと途中の経路に切られるので、待つ間はこの間隔で確かめ直し、呼ぶ側に知らせる。 */
const TICK_MS = 20_000;

export async function waitForEvents(
  env: WaitEnv,
  me: string,
  threadId: string | undefined,
  timeoutMs: number,
  onTick?: () => void,
  signal?: AbortSignal,
): Promise<db.MentionPlace[]> {
  let arrived = false;
  let wake: (() => void) | undefined;
  const unsubscribe = env.HUB.subscribe((f) => {
    if (f.type !== "post" || f.author === me) return;
    arrived = true;
    wake?.();
  });
  const started = Date.now();
  try {
    for (;;) {
      arrived = false;
      const found = db.unreadMentions(env.DB, me, threadId);
      if (found.length > 0) return found;
      const left = timeoutMs - (Date.now() - started);
      if (left <= 0 || signal?.aborted) return [];
      // 確かめている間に来た投稿は arrived に残るので、待ち始めずに確かめ直す。
      if (!arrived) {
        await new Promise<void>((resolve) => {
          const done = () => {
            clearTimeout(timer);
            signal?.removeEventListener("abort", done);
            wake = undefined;
            resolve();
          };
          const timer = setTimeout(done, Math.min(left, TICK_MS));
          wake = done;
          signal?.addEventListener("abort", done);
        });
      }
      if (onTick && !signal?.aborted && Date.now() - started < timeoutMs) onTick();
    }
  } finally {
    unsubscribe();
  }
}

// ---- 待つURL ----
// エージェントは、道具が返すURLへ繋ぐコマンドをシェルの裏で動かしてターンを終える。呼ばれるとコマンドが場所を出して終わり、ハーネスがエージェントを起こす。
// コマンドの書き方は道具の説明（apps/mcp/definitions.ts）にあり、道具の結果にはURLだけを入れる。
// シェルにAPIキーを置かずに済むよう、URLにその待ちにだけ使える印を入れる。印で分かるのは呼ばれた場所だけで、本文は読めず、書き込めない。

/** 使われないまま、これだけ経った印は捨てる。 */
const WAIT_IDLE_MS = 7 * 24 * 60 * 60 * 1000;
/** 1回の接続で待つ長さ。過ぎたら何も出さずに閉じ、繋いだ側が繋ぎ直す。 */
const WAIT_HOLD_MS = 10 * 60 * 1000;

/** 印を作り、待つURLを返す。待つ相手は participantId の参加者で、印は発行したAPIキー（keyId）が取り消されると使えなくなる。URLの頭は設定の公開のURLである。 */
export function waitUrl(env: WaitEnv & { ORIGIN: string }, keyId: string, participantId: string, threadId: string | null): string {
  const token = randomToken();
  const now = Date.now();
  env.DB.transaction(() => {
    env.DB.query("DELETE FROM waits WHERE used_at < ?").run(now - WAIT_IDLE_MS);
    env.DB.query("INSERT INTO waits (token_hash, api_key_id, participant_id, thread_id, used_at) VALUES (?, ?, ?, ?, ?)").run(sha256(token), keyId, participantId, threadId, now);
  })();
  return `${env.ORIGIN}/waits/${token}`;
}

export function holdWait(env: WaitEnv, token: string, requestSignal: AbortSignal): Response {
  const hash = sha256(token);
  const wait = env.DB
    .query<{ participant_id: string; thread_id: string | null }, [string, number]>("SELECT participant_id, thread_id FROM waits WHERE token_hash = ? AND used_at >= ?")
    .get(hash, Date.now() - WAIT_IDLE_MS);
  // 待つ側は空でない行が出るまで繋ぎ直すので、使えない印には理由を1行で返し、繋ぎ直し続けさせない。
  if (!wait) return Response.json({ error: "This wait URL is no longer valid." }, { status: 404 });
  env.DB.query("UPDATE waits SET used_at = ? WHERE token_hash = ?").run(Date.now(), hash);

  const abort = new AbortController();
  requestSignal.addEventListener("abort", () => abort.abort());
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const line = (text: string) => controller.enqueue(encoder.encode(`${text}\n`));
      try {
        line("");
        const mentions = await waitForEvents(env, wait.participant_id, wait.thread_id ?? undefined, WAIT_HOLD_MS, () => line(""), abort.signal);
        if (mentions.length > 0) line(JSON.stringify({ mentions: mentions.map((m) => ({ thread: m.thread_id, seq: m.seq })) }));
      } catch (e) {
        // 相手が先に切ると、書き込みが理由のない失敗になる。それは待ちの終わりとして扱う。
        if (!abort.signal.aborted) log.error({ err: e }, "wait failed");
      } finally {
        try {
          controller.close();
        } catch {
          // すでに相手が閉じている。
        }
      }
    },
    cancel() {
      abort.abort();
    },
  });
  return new Response(body, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
}
