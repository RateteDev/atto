// 所有者1人のための認証。所有者はアプリでもブラウザでもパスキーでログインし、エージェントは所有者が発行したAPIキーで繋ぐ。
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import * as db from "./db";

/** client は所有者のパスキーでのログイン、api_key はエージェントのAPIキーである。 */
export type SessionKind = "client" | "api_key";
export type Session = { id: string; kind: SessionKind; participant_id: string; name: string; last_used_at: number };
export type AuthEnv = { DB: D1Database; ANDROID_CERT_SHA256?: string };

const DAY = 24 * 60 * 60 * 1000;
export const CLIENT_TTL_MS = 14 * DAY;
export const STALE_AFTER_MS = 30 * DAY;
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
export const COOKIE = "itoguchi_session";
export const APP_NAME = "Itoguchi";

export class AuthError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;
const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
export const randomToken = () => base64url(crypto.getRandomValues(new Uint8Array(32)));
export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ---- ログイン状態 ----

export function tokenOf(request: Request): string | undefined {
  const bearer = request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (bearer) return bearer.trim();
  const cookie = request.headers.get("Cookie") ?? "";
  return cookie.split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) || undefined;
}

export async function sessionOf(env: AuthEnv, request: Request): Promise<Session | undefined> {
  const token = tokenOf(request);
  if (!token) return undefined;
  const now = Date.now();
  const s = await env.DB.prepare("SELECT id, kind, participant_id, name, last_used_at, expires_at FROM sessions WHERE token_hash = ?")
    .bind(await sha256(token))
    .first<Session & { expires_at: number | null }>();
  if (!s || (s.expires_at !== null && s.expires_at < now)) return undefined;
  // 最終利用日時は1日に1回だけ書き直し、要求ごとの書き込みを避ける。
  if (now - s.last_used_at > DAY) await env.DB.prepare("UPDATE sessions SET last_used_at = ? WHERE id = ?").bind(now, s.id).run();
  return s;
}

async function createSession(env: AuthEnv, kind: SessionKind, participantId: string, name: string): Promise<string> {
  const token = randomToken();
  const now = Date.now();
  await env.DB.prepare("INSERT INTO sessions (id, token_hash, kind, participant_id, name, created_at, last_used_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(newId("ss"), await sha256(token), kind, participantId, name, now, now, kind === "client" ? now + CLIENT_TTL_MS : null)
    .run();
  return token;
}

export async function endSession(env: AuthEnv, request: Request): Promise<void> {
  const token = tokenOf(request);
  if (token) await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
}

// ブラウザとアプリのログイン状態はHttpOnlyのCookieに置き、画面のスクリプトから読めないようにする。
export function sessionCookie(token: string, maxAgeMs: number): string {
  return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${Math.floor(maxAgeMs / 1000)}`;
}
export const clearCookie = `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
// ---- パスキー ----

// パスキーは開いているドメインに結び付く。Androidのアプリからは、署名の証明書から導いた呼び出し元も名乗られる。
function relyingParty(env: AuthEnv, request: Request) {
  const url = new URL(request.url);
  const origins = [url.origin];
  if (env.ANDROID_CERT_SHA256) {
    const bytes = Uint8Array.from(env.ANDROID_CERT_SHA256.split(":").map((pair) => Number.parseInt(pair, 16)));
    origins.push(`android:apk-key-hash:${base64url(bytes)}`);
  }
  return { rpID: url.hostname, origins };
}

export async function passkeyRegistered(env: AuthEnv): Promise<boolean> {
  return (await env.DB.prepare("SELECT 1 FROM passkeys LIMIT 1").first()) !== null;
}

async function saveChallenge(env: AuthEnv, challenge: string): Promise<string> {
  const id = newId("ch");
  await env.DB.batch([
    env.DB.prepare("DELETE FROM challenges WHERE expires_at < ?").bind(Date.now()),
    env.DB.prepare("INSERT INTO challenges (id, challenge, expires_at) VALUES (?, ?, ?)").bind(id, challenge, Date.now() + CHALLENGE_TTL_MS),
  ]);
  return id;
}

async function takeChallenge(env: AuthEnv, id: unknown): Promise<string> {
  if (typeof id !== "string") throw new AuthError(400, "challenge_id is required");
  const row = await env.DB.prepare("DELETE FROM challenges WHERE id = ? RETURNING challenge, expires_at").bind(id).first<{ challenge: string; expires_at: number }>();
  if (!row || row.expires_at < Date.now()) throw new AuthError(400, "challenge expired");
  return row.challenge;
}

export async function registrationOptions(env: AuthEnv, request: Request) {
  if (await passkeyRegistered(env)) throw new AuthError(409, "a passkey is already registered");
  const { rpID } = relyingParty(env, request);
  const options = await generateRegistrationOptions({
    rpName: APP_NAME,
    rpID,
    userName: `${APP_NAME} user`,
    userDisplayName: APP_NAME,
    attestationType: "none",
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  });
  return { challenge_id: await saveChallenge(env, options.challenge), options };
}

export async function register(env: AuthEnv, request: Request, body: { challenge_id?: unknown; response?: RegistrationResponseJSON }): Promise<string> {
  const challenge = await takeChallenge(env, body.challenge_id);
  if (!body.response) throw new AuthError(400, "response is required");
  const { rpID, origins } = relyingParty(env, request);
  const v = await verifyRegistrationResponse({ response: body.response, expectedChallenge: challenge, expectedOrigin: origins, expectedRPID: rpID });
  if (!v.verified) throw new AuthError(400, "passkey was not verified");
  const c = v.registrationInfo.credential;
  // 早いもの勝ち。確かめている間に他の登録が済んでいたら、この登録は捨てる。
  const r = await env.DB.prepare("INSERT INTO passkeys (id, public_key, counter, transports, created_at) SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM passkeys)")
    .bind(c.id, c.publicKey, c.counter, JSON.stringify(c.transports ?? []), Date.now())
    .run();
  if (r.meta.changes !== 1) throw new AuthError(409, "a passkey is already registered");
  return createSession(env, "client", "owner", "アプリ");
}

export async function authenticationOptions(env: AuthEnv, request: Request) {
  const { rpID } = relyingParty(env, request);
  const options = await generateAuthenticationOptions({ rpID, userVerification: "required" });
  return { challenge_id: await saveChallenge(env, options.challenge), options };
}

export async function authenticate(env: AuthEnv, request: Request, body: { challenge_id?: unknown; response?: AuthenticationResponseJSON }): Promise<string> {
  const challenge = await takeChallenge(env, body.challenge_id);
  if (!body.response) throw new AuthError(400, "response is required");
  const pk = await env.DB.prepare("SELECT id, public_key, counter, transports FROM passkeys WHERE id = ?")
    .bind(body.response.id)
    .first<{ id: string; public_key: ArrayBuffer | number[]; counter: number; transports: string | null }>();
  if (!pk) throw new AuthError(401, "unknown passkey");
  const { rpID, origins } = relyingParty(env, request);
  const v = await verifyAuthenticationResponse({
    response: body.response,
    expectedChallenge: challenge,
    expectedOrigin: origins,
    expectedRPID: rpID,
    credential: { id: pk.id, publicKey: new Uint8Array(pk.public_key), counter: pk.counter, transports: pk.transports ? JSON.parse(pk.transports) : undefined },
  });
  if (!v.verified) throw new AuthError(401, "passkey was not verified");
  await env.DB.prepare("UPDATE passkeys SET counter = ? WHERE id = ?").bind(v.authenticationInfo.newCounter, pk.id).run();
  return createSession(env, "client", "owner", "アプリ");
}

export const clientCookie = (token: string) => sessionCookie(token, CLIENT_TTL_MS);

// ---- エージェントのAPIキー ----

export const cleanName = (name: unknown) => {
  if (typeof name !== "string" || !name.trim()) throw new AuthError(400, "name is required");
  return name.trim().slice(0, 40);
};

/**
 * 参加者は@今の名前で呼ばれるため、名前を呼びかけの宛先として1人に決める。
 * 名前が self 以外の参加者に使われていれば断る。比べ方は呼びかけと同じく英字の大小を区別しない。
 */
export async function requireFreeName(env: AuthEnv, name: string, self?: string): Promise<void> {
  const holder = await db.participantNamed(env.DB, name);
  if (holder && holder.id !== self) throw new AuthError(409, `name is already used by another participant: ${holder.name}`);
}

// 同じ名前のエージェントがいれば、その参加者にキーを足す。キーを作り直しても、呼びかけの宛先と過去の発言が1人のまま続く。
export async function issueApiKey(env: AuthEnv, rawName: unknown): Promise<string> {
  const name = cleanName(rawName);
  const holder = await db.participantNamed(env.DB, name);
  if (holder && holder.kind !== "agent") throw new AuthError(409, `name is already used by another participant: ${holder.name}`);
  if (holder) return createSession(env, "api_key", holder.id, holder.name);
  const id = newId("pt");
  await env.DB.prepare("INSERT INTO participants (id, kind, name, icon, created_at) VALUES (?, 'agent', ?, NULL, ?)").bind(id, name, Date.now()).run();
  return createSession(env, "api_key", id, name);
}

// ---- 発行したAPIキーの一覧 ----

export type ApiKey = { id: string; name: string; participant_id: string; created_at: number; last_used_at: number; stale: boolean };

export async function apiKeys(env: AuthEnv): Promise<ApiKey[]> {
  const rows = await env.DB.prepare(
    `SELECT s.id, p.name, s.participant_id, s.created_at, s.last_used_at
     FROM sessions s JOIN participants p ON p.id = s.participant_id WHERE s.kind = 'api_key' ORDER BY s.created_at`,
  ).all<Omit<ApiKey, "stale">>();
  const now = Date.now();
  return rows.results.map((r) => ({ ...r, stale: now - r.last_used_at > STALE_AFTER_MS }));
}

export async function removeApiKey(env: AuthEnv, id: string): Promise<void> {
  await env.DB.prepare("DELETE FROM sessions WHERE id = ? AND kind = 'api_key'").bind(id).run();
}
