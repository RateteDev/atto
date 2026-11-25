import { randomToken, type Session, sha256 } from "./auth";
import * as db from "./db";
import { type Hub, openFeed } from "./hub";

/** 待った結果。呼ばれた場所だけを返し、本文は含めない。中身は read_thread でスレッドの流れごと読ませる。cursor は次に待つときの after である。 */
export function eventsOf(mentions: db.Mention[], after: number) {
  const cursor = mentions.length > 0 ? mentions[mentions.length - 1].seq : after;
  return { cursor, mentions: mentions.map((m) => ({ thread: m.thread_id, seq: m.seq })) };
}

export type WaitEnv = { DB: D1Database; HUB: DurableObjectNamespace<Hub> };

/** 繋いだまま何も送らないと途中の経路に切られるので、待つ間はこの間隔で確かめ直し、呼ぶ側に知らせる。 */
const TICK_MS = 20_000;

// 自分を@で呼ぶ新しい投稿が来るまで待つ。先に配信へ繋いでから確かめるので、その間の投稿を取りこぼさない。
// APIキーでのロングポーリング（GET /api/events）と、待つコマンドの口（GET /waits/<印>）の両方がこれを使う。
export async function waitForEvents(
  env: WaitEnv,
  me: string,
  after: number,
  threadId: string | undefined,
  timeoutMs: number,
  onTick?: () => Promise<void>,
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
        const timer = setTimeout(done, Math.min(left, TICK_MS));
        ws.addEventListener("message", onMessage);
        signal?.addEventListener("abort", done);
      });
      if (onTick && Date.now() - started < timeoutMs) await onTick();
    }
  } finally {
    try {
      ws.close(1000, "done");
    } catch {}
  }
}

// ---- 待つコマンド ----
// エージェントは、道具が返すコマンドをシェルの裏で動かしてターンを終える。呼ばれるとコマンドが場所を出して終わり、ハーネスがエージェントを起こす。
// シェルにAPIキーを置かずに済むよう、URLにその待ちにだけ使える印を入れる。印で分かるのは呼ばれた場所だけで、本文は読めず、書き込めない。

/** 使われないまま、これだけ経った印は捨てる。 */
const WAIT_IDLE_MS = 7 * 24 * 60 * 60 * 1000;
/** 1回の接続で待つ長さ。過ぎたら何も出さずに閉じ、コマンドの側が繋ぎ直す。 */
const WAIT_HOLD_MS = 10 * 60 * 1000;

/** 印を作り、シェルでそのまま動かせるコマンドを返す。結果が出るまで繋ぎ直し続け、1行でも出たら終わる。 */
export async function waitCommand(env: WaitEnv, session: Session, origin: string, after: number, threadId: string | null): Promise<string> {
  const token = randomToken();
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM waits WHERE used_at < ?").bind(now - WAIT_IDLE_MS),
    env.DB.prepare("INSERT INTO waits (token_hash, session_id, thread_id, after_seq, used_at) VALUES (?, ?, ?, ?, ?)").bind(await sha256(token), session.id, threadId, after, now),
  ]);
  return `until curl -sN '${origin}/waits/${token}' | grep .; do sleep 5; done`;
}

/**
 * 待つコマンドが繋ぐ口。呼ばれるまで空行だけを送り、呼ばれたら場所を1行で送って閉じる。
 * 知らせ終えた位置を印に残すので、同じコマンドを動かし直すと、その続きから待つ。
 */
export async function holdWait(env: WaitEnv, token: string, signal: AbortSignal, waitUntil: (p: Promise<unknown>) => void): Promise<Response> {
  const hash = await sha256(token);
  const wait = await env.DB.prepare(
    `SELECT s.participant_id, w.thread_id, w.after_seq FROM waits w JOIN sessions s ON s.id = w.session_id WHERE w.token_hash = ? AND w.used_at >= ?`,
  )
    .bind(hash, Date.now() - WAIT_IDLE_MS)
    .first<{ participant_id: string; thread_id: string | null; after_seq: number }>();
  // コマンドは1行でも出れば終わるので、使えない印は理由を出して終わらせ、繋ぎ直し続けさせない。
  if (!wait) return Response.json({ error: "This wait command is no longer valid. Get a new one with wait_command." }, { status: 404 });
  await env.DB.prepare("UPDATE waits SET used_at = ? WHERE token_hash = ?").bind(Date.now(), hash).run();

  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const line = (text: string) => writer.write(new TextEncoder().encode(`${text}\n`));
  waitUntil(
    (async () => {
      try {
        await line("");
        const mentions = await waitForEvents(env, wait.participant_id, wait.after_seq, wait.thread_id ?? undefined, WAIT_HOLD_MS, () => line(""), signal);
        if (mentions.length === 0) return;
        const result = eventsOf(mentions, wait.after_seq);
        // 送れてから位置を進める。相手が切れていて送れなければ、次に繋いだときに同じ呼びかけを知らせる。
        await line(JSON.stringify(result));
        await env.DB.prepare("UPDATE waits SET after_seq = ? WHERE token_hash = ?").bind(result.cursor, hash).run();
      } catch (e) {
        // 相手が先に切ると、書き込みが理由のない失敗になる。それは待ちの終わりとして扱う。
        if (e instanceof Error) console.error("wait", e);
      } finally {
        await writer.close().catch(() => {});
      }
    })(),
  );
  return new Response(readable, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
}
