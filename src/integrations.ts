// 外の連携。スレッドで起きたことを所有者が決めたURLへ知らせ、受け取り用のURLで届いた知らせをスレッドへ投稿する。
// 知らせを受けて何をするか（VMを起こすなど）は連携の側が決め、ここはハーネスにも連携の中身にも依存しない出来事だけを扱う。
// どちらの向きも、推測できない長いURLそのものを秘密とする。知らせる先のURLは所有者が連携の側で作って入れ、受け取り用のURLはここが発行してハッシュだけを置く。
import { AuthError, cleanName, randomToken, requireFreeName, sha256 } from "./auth";
import * as db from "./db";
import { type Hub, hubOf } from "./hub";

export type IntegrationEnv = { DB: D1Database; HUB: DurableObjectNamespace<Hub> };

export type Integration = {
  id: string;
  participant_id: string;
  name: string;
  url: string;
  last_result: "delivered" | "failed" | null;
  last_detail: string | null;
  last_sent_at: number | null;
  created_at: number;
};

/** 連携へ送る出来事。スレッドの中身は作られたときにだけ載せ、閉じたときはidだけを送る。 */
export type IntegrationEvent =
  | {
      type: "thread.created";
      thread: { id: string; url: string; tags: string[]; created_by: { id: string; name: string }; first_post: string };
    }
  | {
      /** 参加者の発言が保存された。本文は載せず、呼ばれた名前（待つ道具で起きる相手と同じ判定）を載せる。 */
      type: "post.created";
      thread: { id: string; url: string };
      post: { seq: number; author: { id: string; name: string; kind: "owner" | "agent" }; mentions: string[] };
    }
  | { type: "thread.closed"; thread: { id: string } }
  | { type: "test" };

/** 知らせる先が応えるのを待つ長さ。連携の側は受け取ったらすぐに応え、重い処理はその後で行う前提である。 */
const DELIVERY_TIMEOUT_MS = 10_000;

/** 受け取る知らせの幅の上限。全角1・半角0.5で数え、狭い画面でも送り主と知らせを1行に収めるための値である。Meplyの区切り通知と同じ数え方をする。 */
export const NOTICE_WIDTH = 20;

const newId = () => `ig_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;
export const hookUrl = (origin: string, token: string) => `${origin}/hooks/${token}`;

function cleanUrl(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) throw new AuthError(400, "url is required");
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new AuthError(400, "url is not a URL");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new AuthError(400, "url must be http or https");
  return url.toString();
}

/** 半角として0.5に数える文字。印字できるASCIIと半角カナだけで、幅の曖昧な文字は1に寄せる。 */
const isHalfWidth = (codePoint: number) => (codePoint >= 0x20 && codePoint <= 0x7e) || (codePoint >= 0xff61 && codePoint <= 0xff9f);

/** 知らせの本文を検査し、前後の空白を除いたものを返す。切り詰めず、満たさなければ理由を返して断る。 */
export function checkNotice(raw: unknown): string {
  if (typeof raw !== "string") throw new AuthError(400, "text is required");
  if (/[\p{Cc}\p{Zl}\p{Zp}]/u.test(raw)) throw new AuthError(400, "text must not contain line breaks or control characters");
  const text = raw.trim();
  if (!text) throw new AuthError(400, "text is required");
  let halves = 0;
  for (const char of text) halves += isHalfWidth(char.codePointAt(0)!) ? 1 : 2;
  if (halves > NOTICE_WIDTH * 2) {
    throw new AuthError(400, `text is too long: ${halves / 2} of ${NOTICE_WIDTH} (full-width characters count 1, ASCII and half-width kana count 0.5). Shorten it`);
  }
  return text;
}

const SELECT = `SELECT i.id, i.participant_id, p.name, i.url, i.last_result, i.last_detail, i.last_sent_at, i.created_at
  FROM integrations i JOIN participants p ON p.id = i.participant_id`;

export async function list(env: IntegrationEnv): Promise<Integration[]> {
  return (await env.DB.prepare(`${SELECT} ORDER BY i.created_at`).all<Integration>()).results;
}

async function get(env: IntegrationEnv, id: string): Promise<Integration> {
  const r = await env.DB.prepare(`${SELECT} WHERE i.id = ?`).bind(id).first<Integration>();
  if (!r) throw new AuthError(404, "no such integration");
  return r;
}

/** 連携を足し、書き手になる参加者を作る。受け取り用のURLの秘密は、ここで1回だけ返す。 */
export async function create(env: IntegrationEnv, body: { name?: unknown; url?: unknown }): Promise<{ id: string; token: string }> {
  const name = cleanName(body.name);
  const url = cleanUrl(body.url);
  const now = Date.now();
  const id = newId();
  const token = randomToken();
  // 消した連携の書き手は、過去の知らせのために残る。同じ名前で足し直したときは、その書き手を使い直して名前を1人に保つ。
  const holder = await db.participantNamed(env.DB, name);
  const reusable =
    holder?.kind === "system" && !(await env.DB.prepare("SELECT 1 FROM integrations WHERE participant_id = ?").bind(holder.id).first());
  if (holder && !reusable) throw new AuthError(409, `name is already used by another participant: ${holder.name}`);
  const participant = reusable ? holder!.id : `pt_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;
  await env.DB.batch([
    ...(reusable ? [] : [env.DB.prepare("INSERT INTO participants (id, kind, name, icon, created_at) VALUES (?, 'system', ?, NULL, ?)").bind(participant, name, now)]),
    env.DB.prepare("INSERT INTO integrations (id, participant_id, url, hook_hash, created_at) VALUES (?, ?, ?, ?, ?)").bind(id, participant, url, await sha256(token), now),
  ]);
  return { id, token };
}

export async function update(env: IntegrationEnv, id: string, body: { name?: unknown; url?: unknown }): Promise<void> {
  const i = await get(env, id);
  const name = cleanName(body.name);
  await requireFreeName(env, name, i.participant_id);
  await env.DB.batch([
    env.DB.prepare("UPDATE participants SET name = ? WHERE id = ?").bind(name, i.participant_id),
    env.DB.prepare("UPDATE integrations SET url = ? WHERE id = ?").bind(cleanUrl(body.url), id),
  ]);
}

/** 受け取り用のURLを作り直す。前のURLはその場で使えなくなる。 */
export async function rotate(env: IntegrationEnv, id: string): Promise<string> {
  await get(env, id);
  const token = randomToken();
  await env.DB.prepare("UPDATE integrations SET hook_hash = ? WHERE id = ?").bind(await sha256(token), id).run();
  return token;
}

export async function remove(env: IntegrationEnv, id: string): Promise<void> {
  await env.DB.prepare("DELETE FROM integrations WHERE id = ?").bind(id).run();
}

/** 1つの連携へ1回だけ送り、結果を最後の1件として残す。届かなくても送り直さない。 */
async function deliver(env: IntegrationEnv, i: Pick<Integration, "id" | "url">, event: IntegrationEvent): Promise<{ result: "delivered" | "failed"; detail: string }> {
  let outcome: { result: "delivered" | "failed"; detail: string };
  try {
    const res = await fetch(i.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
    });
    outcome = { result: res.ok ? "delivered" : "failed", detail: `HTTP ${res.status}` };
  } catch (e) {
    // URLそのものが秘密なので、理由にURLを含めない。
    outcome = { result: "failed", detail: e instanceof Error && e.name === "TimeoutError" ? "timed out" : "could not connect" };
  }
  await env.DB.prepare("UPDATE integrations SET last_result = ?, last_detail = ?, last_sent_at = ? WHERE id = ?").bind(outcome.result, outcome.detail, Date.now(), i.id).run();
  return outcome;
}

async function deliverAll(env: IntegrationEnv, event: IntegrationEvent): Promise<void> {
  const targets = (await env.DB.prepare("SELECT id, url FROM integrations").all<{ id: string; url: string }>()).results;
  if (targets.length === 0) return;
  await Promise.all(targets.map((i) => deliver(env, i, event)));
  await hubOf(env.HUB).publish({ type: "integrations" });
}

export async function test(env: IntegrationEnv, id: string) {
  const outcome = await deliver(env, await get(env, id), { type: "test" });
  await hubOf(env.HUB).publish({ type: "integrations" });
  return outcome;
}

/** 投稿やスレッドの操作のあとに呼ぶ。送るのは応答を返したあとで、操作した側を待たせない。 */
export type Notifier = {
  /** 参加者の発言を保存したあと。発言されたことを知らせ、スレッドで最初の発言なら、その前にスレッドができたと知らせる。 */
  posted: (threadId: string, seq: number) => void;
  /** 開いていたスレッドを閉じたあと。 */
  closed: (threadId: string) => void;
};

export function notifier(env: IntegrationEnv, waitUntil: (p: Promise<unknown>) => void, origin: string): Notifier {
  const run = (work: () => Promise<void>) => waitUntil(work().catch((e) => console.error("integrations", e)));
  const threadUrl = (id: string) => `${origin}/#/t/${id}`;
  return {
    posted: (threadId, seq) =>
      run(async () => {
        const [thread, [post], first, mentions] = await Promise.all([
          db.getThread(env.DB, threadId),
          db.readPosts(env.DB, threadId, seq - 1, 1),
          db.isFirstSpoken(env.DB, threadId, seq),
          db.calledNames(env.DB, seq),
        ]);
        if (!thread || !post || post.seq !== seq) return;
        // 受け取る側が呼ばれた投稿より先にスレッドを知れるよう、作られたことを先に知らせる。
        if (first) {
          const creator = await db.getParticipant(env.DB, thread.created_by);
          await deliverAll(env, {
            type: "thread.created",
            thread: {
              id: thread.id,
              url: threadUrl(thread.id),
              tags: thread.tags,
              created_by: { id: thread.created_by, name: creator?.name ?? thread.created_by },
              first_post: post.body,
            },
          });
        }
        await deliverAll(env, {
          type: "post.created",
          thread: { id: thread.id, url: threadUrl(thread.id) },
          post: { seq, author: { id: post.author, name: post.author_name ?? post.author, kind: post.author_kind === "owner" ? "owner" : "agent" }, mentions },
        });
      }),
    closed: (threadId) => run(() => deliverAll(env, { type: "thread.closed", thread: { id: threadId } })),
  };
}

/** 受け取り用のURLに届いた知らせを、その連携の書き手でスレッドへ投稿する。 */
export async function receive(env: IntegrationEnv, token: string, body: { thread?: unknown; text?: unknown }): Promise<db.Post> {
  const i = await env.DB.prepare("SELECT participant_id FROM integrations WHERE hook_hash = ?").bind(await sha256(token)).first<{ participant_id: string }>();
  if (!i) throw new AuthError(404, "no such hook");
  if (typeof body.thread !== "string" || !(await db.getThread(env.DB, body.thread))) throw new AuthError(404, "no such thread");
  const p = await db.addNotice(env.DB, body.thread, i.participant_id, checkNotice(body.text));
  await hubOf(env.HUB).publish({ type: "post", seq: p.seq, thread_id: p.thread_id, author: p.author });
  return p;
}
