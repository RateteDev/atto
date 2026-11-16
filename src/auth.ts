// 所有者1人のための認証。所有者のアプリはパスキーで、それ以外の環境は所有者の承認とコードでログインする。
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import * as db from "./db";

export type SessionKind = "client" | "browser" | "agent" | "api_key";
export type Session = { id: string; kind: SessionKind; participant_id: string; name: string; last_used_at: number };
export type AuthEnv = { DB: D1Database; ANDROID_CERT_SHA256?: string };

const DAY = 24 * 60 * 60 * 1000;
export const CLIENT_TTL_MS = 14 * DAY;
export const STALE_AFTER_MS = 30 * DAY;
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const REQUEST_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_REQUESTS = 5;
const MAX_CODE_ATTEMPTS = 5;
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
// 所有者として書き込む環境のログイン状態は期限を持たないので、ブラウザが受け付ける最長の400日にする。
const BROWSER_COOKIE_MS = 400 * DAY;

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

// ---- 環境のログイン ----

export type LoginRequest = { id: string; kind: "browser" | "agent"; name: string; approved: boolean; created_at: number; expires_at: number };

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

export async function requestLogin(env: AuthEnv, body: { kind?: unknown; name?: unknown }): Promise<LoginRequest> {
  const kind = body.kind === "browser" || body.kind === "agent" ? body.kind : undefined;
  if (!kind) throw new AuthError(400, "kind must be browser or agent");
  const name = cleanName(body.name);
  // エージェントは同じ名前なら同じ参加者として入り直せるが、所有者や連携の名前は使えない。承認を待たせる前に断る。
  if (kind === "agent") {
    const holder = await db.participantNamed(env.DB, name);
    if (holder && holder.kind !== "agent") throw new AuthError(409, `name is already used by another participant: ${holder.name}`);
  }
  const now = Date.now();
  await env.DB.prepare("DELETE FROM login_requests WHERE expires_at < ?").bind(now).run();
  const pending = await env.DB.prepare("SELECT count(*) AS n FROM login_requests").first<{ n: number }>();
  if ((pending?.n ?? 0) >= MAX_PENDING_REQUESTS) throw new AuthError(429, "too many pending login requests");
  const r: LoginRequest = { id: `lr_${randomToken()}`, kind, name, approved: false, created_at: now, expires_at: now + REQUEST_TTL_MS };
  await env.DB.prepare("INSERT INTO login_requests (id, kind, name, created_at, expires_at) VALUES (?, ?, ?, ?, ?)")
    .bind(r.id, r.kind, r.name, r.created_at, r.expires_at)
    .run();
  return r;
}

export async function pendingRequests(env: AuthEnv): Promise<LoginRequest[]> {
  const rows = await env.DB.prepare("SELECT id, kind, name, code_hash IS NOT NULL AS approved, created_at, expires_at FROM login_requests WHERE expires_at >= ? ORDER BY created_at")
    .bind(Date.now())
    .all<Omit<LoginRequest, "approved"> & { approved: number }>();
  return rows.results.map((r) => ({ ...r, approved: Boolean(r.approved) }));
}

// 承認するたびに新しいコードを出す。アプリを開き直してコードを見失っても、承認し直せば続けられる。
export async function approve(env: AuthEnv, id: string): Promise<string> {
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");
  const r = await env.DB.prepare("UPDATE login_requests SET code_hash = ?, attempts = 0 WHERE id = ? AND expires_at >= ?")
    .bind(await sha256(`${id}:${code}`), id, Date.now())
    .run();
  if (r.meta.changes !== 1) throw new AuthError(404, "no such login request");
  return code;
}

export async function reject(env: AuthEnv, id: string): Promise<void> {
  await env.DB.prepare("DELETE FROM login_requests WHERE id = ?").bind(id).run();
}

export async function redeem(env: AuthEnv, id: string, code: unknown): Promise<{ kind: "browser" | "agent"; token: string; cookie?: string }> {
  if (typeof code !== "string" || !code.trim()) throw new AuthError(400, "code is required");
  const r = await env.DB.prepare("SELECT kind, name, code_hash, attempts FROM login_requests WHERE id = ? AND expires_at >= ?")
    .bind(id, Date.now())
    .first<{ kind: "browser" | "agent"; name: string; code_hash: string | null; attempts: number }>();
  if (!r) throw new AuthError(404, "no such login request");
  if (!r.code_hash) throw new AuthError(409, "not approved yet");
  if ((await sha256(`${id}:${code.trim()}`)) !== r.code_hash) {
    if (r.attempts + 1 >= MAX_CODE_ATTEMPTS) await reject(env, id);
    else await env.DB.prepare("UPDATE login_requests SET attempts = attempts + 1 WHERE id = ?").bind(id).run();
    throw new AuthError(401, "wrong code");
  }
  // 同じ要求でログイン状態を2つ作らないよう、消せた側だけが続ける。
  const taken = await env.DB.prepare("DELETE FROM login_requests WHERE id = ?").bind(id).run();
  if (taken.meta.changes !== 1) throw new AuthError(404, "no such login request");
  if (r.kind === "browser") {
    const token = await createSession(env, "browser", "owner", r.name);
    return { kind: r.kind, token, cookie: sessionCookie(token, BROWSER_COOKIE_MS) };
  }
  return { kind: r.kind, token: await createAgent(env, "agent", r.name) };
}

// 同じ名前のエージェントがいれば、その参加者にログイン状態を足す。ログインやキーを作り直しても、呼びかけの宛先と過去の発言が1人のまま続く。
async function createAgent(env: AuthEnv, kind: "agent" | "api_key", name: string): Promise<string> {
  const holder = await db.participantNamed(env.DB, name);
  if (holder && holder.kind !== "agent") throw new AuthError(409, `name is already used by another participant: ${holder.name}`);
  if (holder) return createSession(env, kind, holder.id, holder.name);
  const id = newId("pt");
  await env.DB.prepare("INSERT INTO participants (id, kind, name, icon, created_at) VALUES (?, 'agent', ?, NULL, ?)").bind(id, name, Date.now()).run();
  return createSession(env, kind, id, name);
}

export const issueApiKey = (env: AuthEnv, name: unknown) => createAgent(env, "api_key", cleanName(name));

// ---- 環境の一覧 ----

export type Environment = { id: string; kind: SessionKind; name: string; participant_id: string; created_at: number; last_used_at: number; stale: boolean };

export async function environments(env: AuthEnv): Promise<Environment[]> {
  const rows = await env.DB.prepare(
    `SELECT s.id, s.kind, CASE WHEN s.kind = 'browser' THEN s.name ELSE p.name END AS name, s.participant_id, s.created_at, s.last_used_at
     FROM sessions s JOIN participants p ON p.id = s.participant_id WHERE s.kind != 'client' ORDER BY s.created_at`,
  ).all<Omit<Environment, "stale">>();
  const now = Date.now();
  return rows.results.map((r) => ({ ...r, stale: now - r.last_used_at > STALE_AFTER_MS }));
}

export async function removeEnvironment(env: AuthEnv, id: string): Promise<void> {
  await env.DB.prepare("DELETE FROM sessions WHERE id = ? AND kind != 'client'").bind(id).run();
}
