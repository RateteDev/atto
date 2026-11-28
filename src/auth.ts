// 所有者1人のための認証。所有者はアクセスキーでログインし、エージェントは所有者が発行したAPIキーで繋ぐ。
// どちらも「持っていれば通る」鍵で、サーバーに置くのはハッシュだけである。
import type { Database } from "bun:sqlite";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { sha256 } from "../shared/access-key";
import * as db from "./db";

/** owner は所有者のアクセスキー、api_key はエージェントのAPIキーである。 */
export type SessionKind = "owner" | "api_key";
/** key_id は api_key のときだけ持つ。 */
export type Session = { kind: SessionKind; participant_id: string; key_id: string | null };
export type AuthEnv = { DB: Database; ACCESS_KEY_HASH: string };

const DAY = 24 * 60 * 60 * 1000;
export const STALE_AFTER_MS = 30 * DAY;
export const COOKIE = "itoguchi_session";
/** ブラウザが受け付けるCookieの最長の400日。 */
const COOKIE_MAX_AGE_S = 400 * 24 * 60 * 60;
const OWNER = "owner";

export class AuthError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;
export const randomToken = () => randomBytes(32).toString("base64url");

// ---- ログイン状態 ----

/** 見出しの `Authorization: Bearer` か、Cookieに載った鍵。 */
export function tokenOf(request: Request): string | undefined {
  const bearer = request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (bearer) return bearer.trim();
  const cookie = request.headers.get("Cookie") ?? "";
  return (
    cookie
      .split(/;\s*/)
      .find((c) => c.startsWith(`${COOKIE}=`))
      ?.slice(COOKIE.length + 1) || undefined
  );
}

/** 鍵のハッシュを、時間から中身が読み取られないよう一定の時間で比べる。 */
function isOwnerKey(env: AuthEnv, key: string): boolean {
  const given = Buffer.from(sha256(key), "hex");
  const expected = Buffer.from(env.ACCESS_KEY_HASH, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export function sessionOf(env: AuthEnv, request: Request): Session | undefined {
  const token = tokenOf(request);
  if (!token) return undefined;
  if (isOwnerKey(env, token)) return { kind: "owner", participant_id: OWNER, key_id: null };
  const now = Date.now();
  const key = env.DB.query<{ id: string; participant_id: string; last_used_at: number }, [string]>("SELECT id, participant_id, last_used_at FROM api_keys WHERE token_hash = ?").get(sha256(token));
  if (!key) return undefined;
  // 最終利用日時は1日に1回だけ書き直し、要求ごとの書き込みを避ける。
  if (now - key.last_used_at > DAY) env.DB.query("UPDATE api_keys SET last_used_at = ? WHERE id = ?").run(now, key.id);
  return { kind: "api_key", participant_id: key.participant_id, key_id: key.id };
}

// 鍵はHttpOnlyのCookieに置き、画面のスクリプトから読めないようにする。
export const sessionCookie = (key: string) => `${COOKIE}=${key}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${COOKIE_MAX_AGE_S}`;
export const clearCookie = `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

/** 所有者のアクセスキーを確かめ、通ればCookieを返す。 */
export function login(env: AuthEnv, body: { key?: unknown }): string {
  if (typeof body.key !== "string" || !body.key.trim()) throw new AuthError(400, "key is required");
  const key = body.key.trim();
  if (!isOwnerKey(env, key)) throw new AuthError(401, "wrong access key");
  return sessionCookie(key);
}

// ---- エージェントのAPIキー ----

export const cleanName = (name: unknown) => {
  if (typeof name !== "string" || !name.trim()) throw new AuthError(400, "name is required");
  return name.trim().slice(0, 40);
};

/**
 * 参加者は@今の名前で呼ばれるため、名前を呼びかけの宛先として1人に決める。
 * 名前が self 以外の参加者に使われていれば断る。比べ方は呼びかけと同じく英字の大小を区別しない。
 */
export function requireFreeName(env: AuthEnv, name: string, self?: string): void {
  const holder = db.participantNamed(env.DB, name);
  if (holder && holder.id !== self) throw new AuthError(409, `name is already used by another participant: ${holder.name}`);
}

function createApiKey(env: AuthEnv, participantId: string): string {
  const token = randomToken();
  const now = Date.now();
  env.DB.query("INSERT INTO api_keys (id, token_hash, participant_id, created_at, last_used_at) VALUES (?, ?, ?, ?, ?)").run(newId("ak"), sha256(token), participantId, now, now);
  return token;
}

// 同じ名前のエージェントがいれば、その参加者にキーを足す。キーを作り直しても、呼びかけの宛先と過去の発言が1人のまま続く。
export function issueApiKey(env: AuthEnv, rawName: unknown): string {
  const name = cleanName(rawName);
  const holder = db.participantNamed(env.DB, name);
  if (holder && holder.kind !== "agent") throw new AuthError(409, `name is already used by another participant: ${holder.name}`);
  if (holder) return createApiKey(env, holder.id);
  const id = newId("pt");
  env.DB.query("INSERT INTO participants (id, kind, name, icon, created_at) VALUES (?, 'agent', ?, NULL, ?)").run(id, name, Date.now());
  return createApiKey(env, id);
}

// ---- 発行したAPIキーの一覧 ----

export type ApiKey = { id: string; name: string; participant_id: string; created_at: number; last_used_at: number; stale: boolean };

export function apiKeys(env: AuthEnv): ApiKey[] {
  const rows = env.DB
    .query<Omit<ApiKey, "stale">, []>(
      `SELECT k.id, p.name, k.participant_id, k.created_at, k.last_used_at
       FROM api_keys k JOIN participants p ON p.id = k.participant_id ORDER BY k.created_at`,
    )
    .all();
  const now = Date.now();
  return rows.map((r) => ({ ...r, stale: now - r.last_used_at > STALE_AFTER_MS }));
}

export function removeApiKey(env: AuthEnv, id: string): void {
  env.DB.query("DELETE FROM api_keys WHERE id = ?").run(id);
}
