// アプリを背面に置くとOSが画面への繋がりを止めるので、背面にいる間の発言はこの経路でしか所有者に届かない。
// FCM HTTP v1を直接呼び、サービスアカウントの鍵でJWTを署名してアクセストークンを得る。
import type { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import * as db from "./db";
import { log } from "./log";
import { mentionedIds, showOwnerAlias } from "@itoguchi/shared/mentions";
import { firstLine } from "@itoguchi/shared/title";

export type ServiceAccount = { project_id: string; client_email: string; private_key: string; token_uri: string };
export type PushEnv = { DB: Database; FCM: ServiceAccount | undefined };

const TOKEN_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
/** 端末が繋がらない間、FCMが通知を持っておく長さ。1日より古い発言は、アプリを開けば一覧で分かる。 */
const TTL_SECONDS = 24 * 60 * 60;
/** 通知に載せる本文の長さ。Androidの通知が広げて見せる行数に収まる長さにする。 */
const EXCERPT_LENGTH = 240;
const TITLE_LENGTH = 60;

/** 起動のときに読む。中身が足りなければ、通知を送る段になってからではなく、ここで失敗させる。 */
export function readServiceAccount(file: string): ServiceAccount {
  const a = JSON.parse(readFileSync(file, "utf8")) as Partial<ServiceAccount>;
  if (!a.project_id || !a.client_email || !a.private_key || !a.token_uri) throw new Error(`${file} lacks project_id, client_email, private_key or token_uri`);
  return { project_id: a.project_id, client_email: a.client_email, private_key: a.private_key, token_uri: a.token_uri };
}

const base64url = (data: string | ArrayBuffer) => Buffer.from(typeof data === "string" ? data : new Uint8Array(data)).toString("base64url");

let cached: { token: string; expiresAt: number } | undefined;

/** サービスアカウントの鍵で署名したJWTを、GoogleのOAuthで1時間使えるアクセストークンに替える。 */
async function accessToken(account: ServiceAccount): Promise<string> {
  const now = Date.now();
  if (cached && cached.expiresAt - 60_000 > now) return cached.token;
  const seconds = Math.floor(now / 1000);
  const unsigned = `${base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${base64url(
    JSON.stringify({ iss: account.client_email, scope: TOKEN_SCOPE, aud: account.token_uri, iat: seconds, exp: seconds + 3600 }),
  )}`;
  const pem = account.private_key.replace(/-----(BEGIN|END) [A-Z ]*-----/g, "").replace(/\s+/g, "");
  const key = await crypto.subtle.importKey("pkcs8", Buffer.from(pem, "base64"), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const assertion = `${unsigned}.${base64url(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned)))}`;
  const response = await fetch(account.token_uri, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  const body = (await response.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
  if (!response.ok || !body.access_token) throw new Error(`FCM access token request failed (HTTP ${response.status})`);
  cached = { token: body.access_token, expiresAt: now + (body.expires_in ?? 3600) * 1000 };
  return cached.token;
}

/** 端末の登録が無効になっていたらfalseを返す。ほかの失敗は投げる。 */
async function send(account: ServiceAccount, token: string, data: Record<string, string>): Promise<boolean> {
  const response = await fetch(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
    method: "POST",
    headers: { authorization: `Bearer ${await accessToken(account)}`, "content-type": "application/json" },
    // 通知の見た目はアプリが作る。dataだけを優先度を上げて送ると、端末が眠っていてもアプリが受け取り、前面にいるときは出さないと決められる。
    body: JSON.stringify({ message: { token, data, android: { priority: "HIGH", ttl: `${TTL_SECONDS}s` } } }),
  });
  if (response.ok) return true;
  const body = (await response.json().catch(() => ({}))) as { error?: { status?: string; details?: { errorCode?: string }[] } };
  const code = body.error?.details?.find((d) => d.errorCode)?.errorCode ?? body.error?.status ?? "";
  if (code === "UNREGISTERED") return false;
  throw new Error(`FCM send failed (HTTP ${response.status} ${code})`);
}

/** 通知に載せる文。Markdownの記号と、本文の埋め込みの行を落とす。画面の抜粋ほど正確でなくてよく、読んで誰の何の話か分かればよい。 */
export function plainExcerpt(body: string, length: number): string {
  const text = body
    .replace(/^:::svg\{[^\n]*\n[\s\S]*?^:::[ \t]*$/gm, "[図]")
    .replace(/^```[^\n]*\n[\s\S]*?^```[ \t]*$/gm, "[コード]")
    .replace(/^::image\{.*\}[ \t]*$/gm, "[画像]")
    .replace(/^::video\{.*\}[ \t]*$/gm, "[動画]")
    .replace(/^::[\w-]+\{.*\}[ \t]*$/gm, "[リンク]")
    .replace(/^:::[\w-]*(\{.*\})?[ \t]*$/gm, "")
    .replace(/^\|?[ \t]*:?-{3,}[ \t:|-]*$/gm, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "[画像]")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^[ \t]{0,3}(#{1,6}|>|[-*+]|\d+\.)[ \t]+/gm, "")
    .replace(/[*_`~|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
}

/** アプリが渡した登録トークンを覚える。トークンの形でなければfalseを返す。 */
export function registerDevice(env: PushEnv, token: unknown): boolean {
  if (typeof token !== "string" || token.length < 20 || token.length > 4096 || !/^[A-Za-z0-9_:.-]+$/.test(token)) return false;
  env.DB.query("INSERT OR IGNORE INTO devices (token, created_at) VALUES (?, ?)").run(token, Date.now());
  return true;
}

async function broadcast(env: PushEnv, account: ServiceAccount, data: Record<string, string>): Promise<void> {
  const devices = env.DB.query<{ token: string }, []>("SELECT token FROM devices").all();
  if (devices.length === 0) return;
  const results = await Promise.allSettled(
    devices.map(async ({ token }) => {
      if (!(await send(account, token, data))) env.DB.query("DELETE FROM devices WHERE token = ?").run(token);
    }),
  );
  for (const r of results) if (r.status === "rejected") log.error({ err: r.reason }, "push failed");
}

export async function dismiss(env: PushEnv, threadId: string): Promise<void> {
  if (env.FCM) await broadcast(env, env.FCM, { dismiss: threadId });
}

export async function posted(env: PushEnv, threadId: string, seq: number): Promise<void> {
  const account = env.FCM;
  if (!account) return;
  const post = db.getPost(env.DB, threadId, seq);
  if (!post || post.author_kind !== "agent") return;
  const callables = db.callables(env.DB);
  const owner = callables.find((c) => c.kind === "owner")!;
  if (!mentionedIds(post.body, callables).includes(owner.id)) return;
  const title = db.getThread(env.DB, threadId)?.title ?? firstLine(db.firstBody(env.DB, threadId));
  const data = {
    thread: threadId,
    seq: String(seq),
    author: post.author_name ?? post.author,
    body: plainExcerpt(showOwnerAlias(post.body, callables), EXCERPT_LENGTH),
    title: plainExcerpt(showOwnerAlias(title, callables), TITLE_LENGTH),
  };
  await broadcast(env, account, data);
}
