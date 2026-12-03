// 所有者1人のための認証。所有者はアクセスキー、エージェントは所有者が発行したAPIキーで繋ぐ。
// どちらも「持っていれば通る」鍵で、サーバーに置くのはハッシュだけである。
// APIキーは認証だけを担い、エージェントが誰として書くかは、毎回のリクエストの名前の見出しで決まる。
import type { Database } from "bun:sqlite";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { sha256 } from "@itoguchi/shared/access-key";
import { OWNER_ALIAS } from "@itoguchi/shared/mentions";
import { MAX_NAME_LENGTH, NAME_HEADER } from "@itoguchi/shared/profile";
import * as db from "./db";
import type { Hub } from "./hub";
import { HttpError } from "./http-error";

/** owner は所有者のアクセスキー、api_key はエージェントのAPIキーである。 */
export type Session = { kind: "owner" } | { kind: "api_key"; key_id: string };
export type AuthEnv = { DB: Database; HUB: Hub; ACCESS_KEY_HASH: string };

const DAY = 24 * 60 * 60 * 1000;
export const STALE_AFTER_MS = 30 * DAY;
const COOKIE = "itoguchi_session";
const OWNER = "owner";

const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;
export const randomToken = () => randomBytes(32).toString("base64url");

// ---- 鍵の確かめ ----

/** 見出しの `Authorization: Bearer` か、Cookieに載った鍵。Cookieは所有者のアプリが焼き込んだ鍵で、サーバーは発行しない。 */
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
  if (isOwnerKey(env, token)) return { kind: "owner" };
  const key = env.DB.query<{ id: string; last_used_at: number }, [string]>("SELECT id, last_used_at FROM api_keys WHERE token_hash = ?").get(sha256(token));
  if (!key) return undefined;
  // 最終利用日時は1日に1回だけ書き直し、要求ごとの書き込みを避ける。
  const now = Date.now();
  if (now - key.last_used_at > DAY) env.DB.query("UPDATE api_keys SET last_used_at = ? WHERE id = ?").run(now, key.id);
  return { kind: "api_key", key_id: key.id };
}

// ---- 参加者 ----

export const cleanName = (name: unknown) => {
  if (typeof name !== "string" || !name.trim()) throw new HttpError(400, "name is required");
  const trimmed = name.trim();
  if ([...trimmed].length > MAX_NAME_LENGTH) throw new HttpError(400, `name is too long: at most ${MAX_NAME_LENGTH} characters`);
  if (/\p{Cc}/u.test(trimmed)) throw new HttpError(400, "name must not contain control characters");
  return trimmed;
};

/**
 * 参加者は@今の名前で呼ばれるため、名前を呼びかけの宛先として1人に決める。
 * 名前が self 以外の参加者に使われていれば断る。比べ方は呼びかけと同じく英字の大小を区別しない。
 */
export function requireFreeName(env: AuthEnv, name: string, self?: string): void {
  const holder = db.participantNamed(env.DB, name);
  if (holder && holder.id !== self) throw new HttpError(409, `name is already used by another participant: ${holder.name}`);
}

/**
 * 要求の書き手になる参加者。所有者はアクセスキーの1人で、エージェントは名前の見出しで引き、いなければ作る。
 * 同じ名前は同じ参加者なので、別のセッションや別のAPIキーで繋いでも、呼びかけの宛先と過去の発言が1人のまま続く。
 * 所有者と同じ名前は、呼びかけの宛先を所有者と取り違えるので断る。
 */
export function participantOf(env: AuthEnv, session: Session, request: Request): db.Participant {
  if (session.kind === "owner") return db.getParticipant(env.DB, OWNER)!;
  const raw = request.headers.get(NAME_HEADER);
  if (raw === null) throw new HttpError(400, `${NAME_HEADER} header is required: the name this agent appears as, percent-encoded as UTF-8`);
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    throw new HttpError(400, `${NAME_HEADER} must be percent-encoded UTF-8`);
  }
  const name = cleanName(decoded);
  if (name.toLowerCase() === OWNER_ALIAS) throw new HttpError(409, `"${OWNER_ALIAS}" is reserved for mentioning the owner; connect with another name`);
  const holder = db.participantNamed(env.DB, name);
  if (holder?.kind === "owner") throw new HttpError(409, `name is already used by the owner: ${holder.name}`);
  if (holder) return holder;
  const created = db.createAgent(env.DB, name);
  env.HUB.publish({ type: "participants" });
  return created;
}

// ---- エージェントのAPIキー ----

export function issueApiKey(env: AuthEnv, rawLabel: unknown): string {
  const label = typeof rawLabel === "string" ? rawLabel.trim() : "";
  if (!label) throw new HttpError(400, "label is required");
  if ([...label].length > MAX_NAME_LENGTH) throw new HttpError(400, `label is too long: at most ${MAX_NAME_LENGTH} characters`);
  const token = randomToken();
  const now = Date.now();
  env.DB.query("INSERT INTO api_keys (id, token_hash, label, created_at, last_used_at) VALUES (?, ?, ?, ?, ?)").run(newId("ak"), sha256(token), label, now, now);
  return token;
}

// ---- 発行したAPIキーの一覧 ----

export type ApiKey = { id: string; label: string; created_at: number; last_used_at: number; stale: boolean };

export function apiKeys(env: AuthEnv): ApiKey[] {
  const rows = env.DB.query<Omit<ApiKey, "stale">, []>("SELECT id, label, created_at, last_used_at FROM api_keys ORDER BY created_at").all();
  const now = Date.now();
  return rows.map((r) => ({ ...r, stale: now - r.last_used_at > STALE_AFTER_MS }));
}

export function removeApiKey(env: AuthEnv, id: string): void {
  env.DB.query("DELETE FROM api_keys WHERE id = ?").run(id);
}
