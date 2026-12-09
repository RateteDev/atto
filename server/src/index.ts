// サーバーの入口。1つのプロセスが、画面（public/）の配信、API、待つURLの口、配信のWebSocketをすべて受け持つ。
import { join, normalize } from "node:path";
import type { PreparedBody } from "@atto/article/prepare";
import { sameMentions } from "@atto/shared/mentions";
import { type Cursor, PAGE_SIZE } from "@atto/shared/paging";
import { isTimeZone } from "@atto/shared/time";
import { MAX_ICON_BYTES, MAX_PREFERENCES_LENGTH } from "@atto/shared/profile";
import { MAX_TITLE_LENGTH } from "@atto/shared/title";
import { MAX_TAG_LENGTH, MAX_TAGS } from "@atto/shared/tags";
import { characterProblem, iconAttachmentId } from "@atto/shared/thread-icon";
import * as auth from "./auth";
import * as db from "./db";
import { embedPost, embedUnembedded, searchPostsHybrid, searchThreadsHybrid } from "./embed";
import { type Env, loadEnv } from "./env";
import { HttpError } from "./http-error";
import { saveIcon } from "./icon";
import { log } from "./log";
import { BodyRejected, prepareForSave, prepareUnprepared, savePrepared, withPrepared } from "./prepare";
import * as push from "./push";
import { buildVoiceContext, transcribePcm } from "./voice";
import { holdWait, waitUrl } from "./wait";

const PUBLIC_DIR = join(import.meta.dir, "..", "..", "human", "web", "public");
// 版は画像の中身のハッシュから導くので、同じ画像を送り直しても画面は読み込み直さず、替えたときだけ新しいURLになる。
const iconUrl = (p: db.Participant) => (p.icon_sha256 ? `/api/participants/${p.id}/icon?v=${p.icon_sha256.slice(0, 8)}` : null);
const participantView = (env: Env, p: db.Participant) => ({ id: p.id, kind: p.kind, name: p.name, icon_url: iconUrl(p), ...(p.kind === "owner" ? db.ownerProfile(env.DB) : {}) });

const bad = (status: number, message: string) => Response.json({ error: message }, { status });

/** 口に渡されたタグを検める。上限はエージェントの道具の定義と同じ値（shared/tags.ts）である。 */
function tagsOf(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_TAGS || value.some((t) => typeof t !== "string" || t.length === 0 || t.length > MAX_TAG_LENGTH)) {
    throw new RangeError(`tags must be an array of up to ${MAX_TAGS} strings of 1 to ${MAX_TAG_LENGTH} characters`);
  }
  return value;
}

function positionOf(name: string, value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  const position = typeof value === "string" ? Number(value) : value;
  if (!Number.isInteger(position) || (position as number) < 0 || value === "") throw new RangeError(`${name} must be a non-negative integer`);
  return position as number;
}

function limitOf(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  const limit = typeof value === "string" ? Number(value) : value;
  if (!Number.isInteger(limit) || (limit as number) < 1 || (limit as number) > PAGE_SIZE || value === "") {
    throw new RangeError(`limit must be an integer between 1 and ${PAGE_SIZE}`);
  }
  return limit as number;
}

function cursorOf(rawBefore: unknown, rawAfter: unknown, rawLimit?: unknown): Cursor {
  const before = positionOf("before", rawBefore);
  const after = positionOf("after", rawAfter);
  const limit = limitOf(rawLimit);
  if (before !== undefined && after !== undefined) throw new RangeError("give either before or after, not both");
  return { before, after, limit };
}

function titleOf(value: unknown): string | null {
  if (value !== null && typeof value !== "string") throw new RangeError("title must be a string or null");
  const title = value?.trim() ?? "";
  if ([...title].length > MAX_TITLE_LENGTH) throw new RangeError(`title must be at most ${MAX_TITLE_LENGTH} characters`);
  if (/\p{Cc}/u.test(title)) throw new RangeError("title must not contain control characters");
  return title || null;
}

function threadIconOf(env: Env, value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== "string") throw new RangeError("icon must be a string or null");
  const attachment = iconAttachmentId(value);
  if (attachment) {
    const a = db.getAttachment(env.DB, attachment);
    if (!a) throw new RangeError("icon refers to an attachment that does not exist");
    if (!a.mime.startsWith("image/")) throw new RangeError("icon must be an image");
    if (a.size === null || a.size > MAX_ICON_BYTES) throw new RangeError(`icon image must be at most ${MAX_ICON_BYTES} bytes`);
    return value;
  }
  const problem = characterProblem(value);
  if (problem === "length") throw new RangeError("icon must be a single character (one emoji counts as one) or an image");
  if (problem === "blank") throw new RangeError("icon must be a visible character, not whitespace");
  return value;
}

function preferencesOf(value: unknown): string {
  if (typeof value !== "string") throw new RangeError("preferences must be a string");
  const preferences = value.replace(/\r\n?/g, "\n").trim();
  if ([...preferences].length > MAX_PREFERENCES_LENGTH) throw new RangeError(`preferences must be at most ${MAX_PREFERENCES_LENGTH} characters`);
  if (/[^\P{Cc}\n\t]/u.test(preferences)) throw new RangeError("preferences must not contain control characters other than newlines and tabs");
  return preferences;
}

/**
 * 投稿を保存して配る。描画準備は知らせる前に残し、画面が読みに来たときにそろっているようにする。
 * 所有者の画面の投稿も、エージェントの投稿も、この1か所を通る。
 */
function savePost(env: Env, author: string, threadId: string, body: string, prepared: PreparedBody | undefined): db.Post {
  const post = db.addPost(env.DB, threadId, author, body);
  if (prepared) savePrepared(env, post, prepared);
  env.HUB.publish({ type: "post", seq: post.seq, thread_id: threadId, author });
  return post;
}

function updateThread(env: Env, id: string, change: { state?: "open" | "archived"; tags?: string[]; title?: string | null; icon?: string | null }): db.Thread {
  if (change.state) db.setThreadState(env.DB, id, change.state);
  if (change.tags) db.setThreadTags(env.DB, id, change.tags);
  if (change.title !== undefined) db.setThreadTitle(env.DB, id, change.title);
  if (change.icon !== undefined) db.setThreadIcon(env.DB, id, change.icon);
  const thread = db.getThread(env.DB, id)!;
  env.HUB.publish({ type: "thread", id, state: thread.state });
  return thread;
}

// 所有者だけが行える操作。APIキーの発行・一覧・取り消しと、音声入力の文字起こし。
async function ownerApi(request: Request, env: Env, parts: string[], url: URL): Promise<Response | undefined> {
  const m = request.method;
  if (parts[0] === "keys") {
    if (parts.length === 1 && m === "GET") return Response.json(auth.apiKeys(env));
    if (parts.length === 1 && m === "POST") {
      const { label } = (await request.json().catch(() => ({}))) as { label?: unknown };
      return Response.json({ token: auth.issueApiKey(env, label) });
    }
    if (parts[1] && m === "DELETE") {
      auth.removeApiKey(env, parts[1]);
      return Response.json({ ok: true });
    }
  }
  if (parts[0] === "voice" && parts[1] === "transcribe" && parts.length === 2 && m === "POST") {
    if (!env.VOICE) return bad(503, "voice input is disabled");
    const pcm = new Uint8Array(await request.arrayBuffer());
    const threadId = url.searchParams.get("thread")?.trim() || null;
    const rawDraft = request.headers.get("X-Atto-Voice-Draft") ?? "";
    let draft = "";
    try {
      draft = rawDraft ? decodeURIComponent(rawDraft) : "";
    } catch {
      draft = "";
    }
    const context = buildVoiceContext(env.DB, threadId, draft);
    return Response.json(await transcribePcm(env.VOICE, pcm, context));
  }
  return undefined;
}

async function api(request: Request, env: Env, session: auth.Session, me: db.Participant, url: URL): Promise<Response> {
  const parts = url.pathname.split("/").filter(Boolean).slice(1); // after "api"
  const m = request.method;

  if (session.kind === "owner") {
    const r = await ownerApi(request, env, parts, url);
    if (r) return r;
  }
  // 所有者のアプリが、発言の通知を受け取る端末として自分を登録する。
  if (parts[0] === "devices" && parts.length === 1 && m === "POST") {
    if (session.kind !== "owner") return bad(403, "only the owner's app can register a device");
    return push.registerDevice(env, ((await request.json().catch(() => ({}))) as { token?: unknown }).token) ? Response.json({ ok: true }) : bad(400, "token is not an FCM registration token");
  }
  // 繋いでいる参加者自身。所有者は名前を画面から替えられ、エージェントの名前は繋ぐたびの見出しで決まるので替えられない。
  if (parts[0] === "me" && parts.length === 1 && m === "GET") return Response.json({ ...participantView(env, me), ...(session.kind === "owner" ? { voice_enabled: env.VOICE !== undefined } : {}) });
  if (parts[0] === "me" && parts.length === 1 && m === "PATCH") {
    if (session.kind !== "owner") return bad(403, "only the owner changes their profile; an agent's name is the one it connects with");
    const { name, time_zone, preferences } = (await request.json().catch(() => ({}))) as { name?: unknown; time_zone?: unknown; preferences?: unknown };
    if (name === undefined && time_zone === undefined && preferences === undefined) return bad(400, "name, time_zone or preferences is required");
    if (time_zone !== undefined && (typeof time_zone !== "string" || !isTimeZone(time_zone))) return bad(400, "time_zone must be an IANA time zone name");
    const next = name === undefined ? undefined : auth.cleanName(name);
    const nextPreferences = preferences === undefined ? undefined : preferencesOf(preferences);
    if (next !== undefined) {
      auth.requireFreeName(env, next, me.id);
      db.renameParticipant(env.DB, me.id, next);
    }
    if (typeof time_zone === "string") db.setTimeZone(env.DB, me.id, time_zone);
    if (nextPreferences !== undefined) db.setPreferences(env.DB, me.id, nextPreferences);
    env.HUB.publish({ type: "participants" });
    return Response.json({ ok: true });
  }
  if (parts[0] === "participants" && parts.length === 1 && m === "GET") return Response.json(db.listParticipants(env.DB).map((p) => participantView(env, p)));
  if (parts[0] === "participants" && parts.length === 1 && m === "POST") {
    const { name } = (await request.json().catch(() => ({}))) as { name?: unknown };
    const { participant, created } = auth.registerAgent(env, name);
    return Response.json({ ...participantView(env, participant), created });
  }
  if (parts[0] === "participants" && parts[1] && parts[2] === "icon" && parts.length === 3 && m === "PUT") {
    const target = db.getParticipant(env.DB, parts[1]);
    if (!target) return bad(404, "no such participant");
    if (target.kind === "owner" && session.kind !== "owner") return bad(403, "only the owner changes the owner's icon");
    const changed = await saveIcon(env, target, request.headers.get("Content-Type") ?? "", await request.arrayBuffer());
    return Response.json({ changed });
  }
  if (parts[0] === "owner" && parts.length === 1 && m === "GET") return Response.json(db.ownerProfile(env.DB));
  if (parts[0] === "participants" && parts[1] && parts[2] === "icon" && parts.length === 3 && m === "GET") {
    const file = await env.FILES.get("icons", parts[1]);
    if (!file) return bad(404, "no icon");
    // 画像はエージェントが上げた任意のファイルなので、SVGのスクリプトがURLを直接開いたときに動かないよう、添付と同じく隔離して返す。
    return new Response(file, {
      headers: {
        "Content-Type": db.iconMime(env.DB, parts[1]) ?? "image/png",
        "Cache-Control": "private, max-age=31536000, immutable",
        "Content-Security-Policy": "sandbox",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  // 画面はスレッドを単位に並べるので当たりをスレッドごとにまとめ、エージェントは当たった投稿そのものを読む。
  if (parts[0] === "search" && parts.length === 1) return Response.json(await searchThreadsHybrid(env, url.searchParams.get("q") ?? ""));
  if (parts[0] === "search" && parts[1] === "posts") {
    const thread = url.searchParams.get("thread");
    if (!thread) return bad(400, "thread is required");
    if (!db.getThread(env.DB, thread)) return bad(404, "no such thread");
    const q = url.searchParams.get("q") ?? "";
    const rawAuthor = url.searchParams.get("author");
    const before = positionOf("before", url.searchParams.get("before"));
    const limit = limitOf(url.searchParams.get("limit"));
    if (rawAuthor !== null) {
      const authorName = rawAuthor.trim();
      if (!authorName) return bad(400, "author must not be empty");
      const participant = authorName.toLowerCase() === "owner" ? db.getParticipant(env.DB, "owner") : db.participantNamed(env.DB, authorName);
      if (!participant) return Response.json({ posts: [], has_older: false });
      return Response.json(await searchPostsHybrid(env, q, thread, { before, authorId: participant.id, limit }));
    }
    if (!q.trim()) return bad(400, "q or author is required");
    return Response.json(await searchPostsHybrid(env, q, thread, { before, limit }));
  }
  // 待つURLを発行する。待つ印はAPIキーに結び付くので、所有者は使えない。
  if (parts[0] === "waits" && parts.length === 1 && m === "POST") {
    if (session.kind !== "api_key") return bad(403, "only an agent waits for mentions; the owner does not");
    const { thread } = (await request.json().catch(() => ({}))) as { thread?: unknown };
    if (thread !== undefined && (typeof thread !== "string" || !db.getThread(env.DB, thread))) return bad(404, "no such thread");
    return Response.json({ url: waitUrl(env, session.key_id, me.id, thread ?? null) });
  }
  if (parts[0] === "threads" && parts.length === 1) {
    if (m === "GET") return Response.json(db.listThreads(env.DB, (url.searchParams.get("state") as "open" | "archived" | "all") ?? "open"));
    if (m === "POST") {
      const { body, tags } = (await request.json().catch(() => ({}))) as { body?: unknown; tags?: unknown };
      if (typeof body !== "string" || !body.trim()) return bad(400, "body is required");
      const prepared = await prepareForSave(env, me.id, body);
      const thread = db.createThread(env.DB, me.id, tagsOf(tags));
      return Response.json({ thread, post: savePost(env, me.id, thread.id, body, prepared) });
    }
  }
  if (parts[0] === "threads" && parts[1]) {
    const thread = db.getThread(env.DB, parts[1]);
    if (!thread) return bad(404, "no such thread");
    if (parts.length === 2 && m === "GET") {
      const page = db.readPage(env.DB, thread.id, cursorOf(url.searchParams.get("before"), url.searchParams.get("after"), url.searchParams.get("limit")));
      return Response.json({ thread, ...page, posts: await withPrepared(env, page.posts) });
    }
    if (parts.length === 2 && m === "PATCH") {
      const { state, tags, title, icon } = (await request.json().catch(() => ({}))) as { state?: unknown; tags?: unknown; title?: unknown; icon?: unknown };
      if (state !== undefined && state !== "open" && state !== "archived") return bad(400, "state must be open or archived");
      if (title !== undefined && session.kind !== "owner") return bad(403, "only the owner renames a thread");
      const change = { state: state as "open" | "archived" | undefined, tags: tags === undefined ? undefined : tagsOf(tags), title: title === undefined ? undefined : titleOf(title), icon: icon === undefined ? undefined : threadIconOf(env, icon) };
      return Response.json(updateThread(env, thread.id, change));
    }
    if (parts.length === 2 && m === "DELETE") {
      if (session.kind !== "owner") return bad(403, "only the owner deletes a thread");
      db.deleteThread(env.DB, thread.id);
      env.HUB.publish({ type: "deleted", id: thread.id });
      return Response.json({ ok: true });
    }
    if (parts[2] === "seen" && m === "POST") {
      if (session.kind !== "owner") return bad(403, "only the owner marks a thread as seen");
      if (db.markSeen(env.DB, thread.id)) push.dismiss(env, thread.id).catch((e) => log.error({ err: e }, "dismissing notifications failed"));
      return Response.json({ ok: true });
    }
    if (parts[2] === "reads" && m === "GET") return Response.json(db.readsOf(env.DB, thread.id, positionOf("from", url.searchParams.get("from"))));
    // 読んだ記録を付けて、記録の後の本文を返す。所有者は読まれる前の投稿を直せるが、記録を付けた後は直せないので、読んだ本文と記録がずれないようにする。
    if (parts[2] === "reads" && m === "POST") {
      const { before, after, limit } = (await request.json().catch(() => ({}))) as { before?: unknown; after?: unknown; limit?: unknown };
      const cursor = cursorOf(before, after, limit);
      const page = db.readPage(env.DB, thread.id, cursor);
      if (db.markRead(env.DB, me.id, thread.id, page.posts)) env.HUB.publish({ type: "read", thread_id: thread.id });
      const posts = page.posts.map((p) => db.getPost(env.DB, thread.id, p.seq)!);
      return Response.json({ thread, ...page, posts });
    }
    if (parts[2] === "posts" && m === "POST") {
      const { body } = (await request.json().catch(() => ({}))) as { body?: unknown };
      if (typeof body !== "string" || !body.trim()) return bad(400, "body is required");
      return Response.json(savePost(env, me.id, thread.id, body, await prepareForSave(env, me.id, body)));
    }
    const seq = parts[2] === "posts" && parts.length === 4 ? Number(parts[3]) : NaN;
    if (Number.isInteger(seq) && m === "GET") {
      const post = db.getPost(env.DB, thread.id, seq);
      if (!post) return bad(404, "no such post");
      return Response.json((await withPrepared(env, [post]))[0]);
    }
    // 所有者が、誰にも読まれていない自分の投稿を画面から直す。呼びかける相手は変えられない。エージェントの道具には直すものを置かない。
    if (Number.isInteger(seq) && m === "PATCH") {
      const { body } = (await request.json().catch(() => ({}))) as { body?: unknown };
      if (typeof body !== "string" || !body.trim()) return bad(400, "body is required");
      const before = db.getPost(env.DB, thread.id, seq);
      if (!before) return bad(404, "no such post");
      if (before.author !== me.id || before.author_kind !== "owner") return bad(403, "only the owner's own posts can be edited");
      if (!sameMentions(before.body, body, db.callables(env.DB))) {
        // 読まれた後は、呼びかけの違いより先に、読まれたことを理由にする。
        return db.isRead(env.DB, thread.id, seq) ? bad(409, "the post has been read and can no longer be edited") : bad(422, "the people mentioned cannot be changed");
      }
      const r = db.editPost(env.DB, thread.id, seq, me.id, body);
      if ("refused" in r) {
        if (r.refused === "read") return bad(409, "the post has been read and can no longer be edited");
        if (r.refused === "archived") return bad(409, "the thread is archived");
        return bad(r.refused === "missing" ? 404 : 403, "the post cannot be edited");
      }
      env.HUB.publish({ type: "edit", seq, thread_id: thread.id });
      return Response.json(r.post);
    }
    if (parts[2] === "state" && m === "POST") {
      const { state } = (await request.json()) as { state: "open" | "archived" };
      if (state !== "open" && state !== "archived") return bad(400, "state must be open or archived");
      updateThread(env, thread.id, { state });
      return Response.json({ ok: true });
    }
  }
  // 添付を上げる。スレッドに結び付けないので、スレッドを立てる最初の投稿より先にも上げられる。
  if (parts[0] === "attachments" && parts.length === 1 && m === "POST") {
    const name = url.searchParams.get("name")?.trim();
    if (!name) return bad(400, "name is required");
    const mime = request.headers.get("Content-Type") ?? "application/octet-stream";
    const a = db.createAttachment(env.DB, me.id, name, mime);
    db.finishUpload(env.DB, a.id, await env.FILES.put("attachments", a.id, request.body));
    return Response.json({ id: a.id, name, mime });
  }
  // 画面がカードやプレビューを描くための情報と、エージェントが中身を取る前に種類と大きさを見るための情報。中身は取らずに、添付の記録だけを返す。
  if (parts[0] === "attachments" && parts[1] && parts[2] === "info" && m === "GET") {
    const a = db.getAttachment(env.DB, parts[1]);
    if (!a) return bad(404, "no such attachment");
    return Response.json(a);
  }
  if (parts[0] === "attachments" && parts[1] && parts.length === 2 && m === "GET") {
    const a = db.getAttachment(env.DB, parts[1]);
    const file = a && (await env.FILES.get("attachments", a.id));
    if (!a || !file) return bad(404, "no such attachment");
    // ?download=1 は保存のボタンから来る。Androidのアプリは attachment の指定を見て端末へ保存する。
    // filename= はASCIIしか読まない受け手のための代わりの名前で、正しい名前は filename* で渡す。
    const disposition = url.searchParams.get("download") === "1" ? "attachment" : "inline";
    const asciiName = a.name.replace(/[^\x20-\x7e]|["\\]/g, "_");
    // 添付はエージェントが上げた任意のファイルなので、URLを直接開いてもこのドメインの文書として動かないよう、隔離して返す。
    // sandbox の文書は別の出どころになり、所有者のログイン状態でAPIを呼べない。画像などを画面が読み込むのには影響しない。
    return new Response(file, {
      headers: {
        "Content-Type": a.mime,
        "Content-Disposition": `${disposition}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(a.name)}`,
        "Cache-Control": "private, max-age=31536000, immutable",
        "Content-Security-Policy": "sandbox",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  return bad(404, "not found");
}

/**
 * 画面を配る。public/ にあるファイルはそのまま、無いパスは画面の入口（index.html）を返し、画面の側が道を解く。
 * 束のファイル名は版で変わらず、手前のCloudflareは返すヘッダーに関わらず4時間覚えさせるため、入口が指す束のURLに更新時刻を付けて、更新を新しいURLとして届ける。
 */
async function page(request: Request, url: URL): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") return bad(405, "method not allowed");
  const path = normalize(join(PUBLIC_DIR, url.pathname));
  const file = path.startsWith(`${PUBLIC_DIR}/`) ? Bun.file(path) : undefined;
  if (file && (await file.exists())) return new Response(file);
  let html = await Bun.file(join(PUBLIC_DIR, "index.html")).text();
  for (const name of ["main.js", "main.css"]) html = html.replaceAll(`/${name}"`, `/${name}?v=${Bun.file(join(PUBLIC_DIR, name)).lastModified}"`);
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" } });
}

async function handle(request: Request, env: Env, upgrade: () => boolean): Promise<Response | undefined> {
  const url = new URL(request.url);

  // 待つURLの口。URLの印がその待ちにだけ使える鍵なので、ログイン状態は見ない。
  const wait = url.pathname.match(/^\/waits\/([\w-]+)$/);
  if (wait && request.method === "GET") return holdWait(env, wait[1], request.signal);

  if (!url.pathname.startsWith("/api/")) return page(request, url);

  try {
    if (url.pathname === "/api/session" && request.method === "POST") {
      const { key } = (await request.json().catch(() => ({}))) as { key?: unknown };
      return new Response(null, { status: 204, headers: { "Set-Cookie": auth.signIn(env, key) } });
    }
    const session = auth.sessionOf(env, request);
    if (!session) return bad(401, "unauthorized");
    const me = auth.participantOf(env, session, request);
    // 画面へ出来事を流す。
    if (url.pathname === "/api/feed") return upgrade() ? undefined : new Response("expected websocket", { status: 426 });
    return await api(request, env, session, me, url);
  } catch (e) {
    if (e instanceof HttpError) return bad(e.status, e.message);
    // 描けない本文は保存しない。誤りの行を、書き手がそのまま直しに行ける形で返す。
    if (e instanceof BodyRejected) return Response.json({ error: e.message, problems: e.problems }, { status: 422 });
    if (e instanceof RangeError) return bad(400, e.message);
    log.error({ method: request.method, path: url.pathname, err: e }, "request failed");
    return bad(500, "internal error");
  }
}

const env = loadEnv();
// どの経路で保存された発言でも、保存して配るこの1か所から、所有者の端末への通知を始める。失敗は発言を妨げず、記録だけ残す。
env.HUB.subscribe((frame) => {
  if (frame.type === "post") {
    push.posted(env, frame.thread_id, frame.seq).catch((e) => log.error({ err: e }, "push failed"));
    embedPost(env, frame.thread_id, frame.seq).catch((e) => log.error({ err: e }, "embed failed"));
  } else if (frame.type === "edit") {
    embedPost(env, frame.thread_id, frame.seq).catch((e) => log.error({ err: e }, "embed failed"));
  } else if (frame.type === "deleted") {
    env.EMBED_INDEX.deleteThread(frame.id);
  }
});
const server = Bun.serve({
  hostname: env.LISTEN_ADDRESS,
  port: env.PORT,
  // 待つURLは20秒ごとに空行を送り、添付の受け渡しや描画準備は10秒を超えることがある。既定の10秒で切られないようにする。
  idleTimeout: 120,
  fetch: (request, server) => handle(request, env, () => server.upgrade(request, { data: undefined })),
  websocket: env.HUB.handlers,
});
log.info(`listening on ${server.url}`);
prepareUnprepared(env).catch((e) => log.error({ err: e }, "preparing posts failed"));
embedUnembedded(env).catch((e) => log.error({ err: e }, "embedding posts failed"));
