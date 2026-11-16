import { createMcpHandler } from "@modelcontextprotocol/server";
import androidApp from "../shared/android-app.json";
import * as auth from "./auth";
import * as db from "./db";
import { Hub, hubOf } from "./hub";
import * as integrations from "./integrations";
import { buildMcpServer, eventsResult, TASKS_EXT } from "./mcp";
import { embedMarkdown } from "../ui/article/markdown";
import { withPrepared } from "./prepare";
import { sameMentions } from "../shared/mentions";

export { Hub };

type Env = auth.AuthEnv & { FILES: R2Bucket; HUB: DurableObjectNamespace<Hub>; TASK_POLL_MS?: string };

const MAX_ICON_BYTES = 1024 * 1024;
const iconUrl = (p: db.Participant) => (p.icon ? `/api/participants/${p.id}/icon?v=${p.icon}` : null);
const participantView = (p: db.Participant) => ({ id: p.id, kind: p.kind, name: p.name, icon_url: iconUrl(p) });

const bad = (status: number, message: string) => Response.json({ error: message }, { status });

const withCookie = (body: unknown, cookie: string) => Response.json(body, { headers: { "Set-Cookie": cookie } });
const publishTo = (env: Env) => (f: Parameters<Hub["publish"]>[0]) => hubOf(env.HUB).publish(f);

// ログインの前に使う入口。パスキー、環境のログイン要求とコードの入力、ログアウトだけを受ける。
async function publicAuth(request: Request, env: Env, path: string): Promise<Response | undefined> {
  const m = request.method;
  const body = async () => (await request.json().catch(() => ({}))) as Record<string, any>;
  if (path === "/api/auth/state" && m === "GET") return Response.json({ registered: await auth.passkeyRegistered(env) });
  if (path === "/api/auth/passkey/register/options" && m === "POST") return Response.json(await auth.registrationOptions(env, request));
  if (path === "/api/auth/passkey/register" && m === "POST") return withCookie({ ok: true }, auth.clientCookie(await auth.register(env, request, await body())));
  if (path === "/api/auth/passkey/login/options" && m === "POST") return Response.json(await auth.authenticationOptions(env, request));
  if (path === "/api/auth/passkey/login" && m === "POST") return withCookie({ ok: true }, auth.clientCookie(await auth.authenticate(env, request, await body())));
  if (path === "/api/auth/requests" && m === "POST") {
    const r = await auth.requestLogin(env, await body());
    await publishTo(env)({ type: "requests" });
    return Response.json({ id: r.id, expires_at: r.expires_at });
  }
  const redeem = path.match(/^\/api\/auth\/requests\/([\w-]+)\/redeem$/);
  if (redeem && m === "POST") {
    const r = await auth.redeem(env, redeem[1], (await body()).code);
    await publishTo(env)({ type: "requests" });
    if (r.kind === "agent") await publishTo(env)({ type: "participants" });
    // 所有者として書き込む環境はブラウザなのでCookieで、エージェントは見出しに載せるトークンで受け取る。
    return r.cookie ? withCookie({ ok: true }, r.cookie) : Response.json({ token: r.token });
  }
  if (path === "/api/auth/logout" && m === "POST") {
    await auth.endSession(env, request);
    return withCookie({ ok: true }, auth.clearCookie);
  }
  return undefined;
}

// 所有者のアプリだけが行える操作。ログインの承認、環境の一覧と取り消し、APIキーの発行、名前とアイコンの設定、連携の管理。
async function clientApi(request: Request, env: Env, parts: string[], origin: string): Promise<Response | undefined> {
  const m = request.method;
  const publish = publishTo(env);
  if (parts[0] === "integrations") {
    const body = async () => (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (parts.length === 1 && m === "GET") return Response.json(await integrations.list(env));
    if (parts.length === 1 && m === "POST") {
      const r = await integrations.create(env, await body());
      await publish({ type: "participants" });
      await publish({ type: "integrations" });
      return Response.json({ id: r.id, hook_url: integrations.hookUrl(origin, r.token) });
    }
    const id = parts[1];
    if (id && parts.length === 2 && m === "PATCH") {
      await integrations.update(env, id, await body());
      await publish({ type: "participants" });
      await publish({ type: "integrations" });
      return Response.json({ ok: true });
    }
    if (id && parts.length === 2 && m === "DELETE") {
      await integrations.remove(env, id);
      await publish({ type: "integrations" });
      return Response.json({ ok: true });
    }
    if (id && parts[2] === "rotate" && m === "POST") return Response.json({ hook_url: integrations.hookUrl(origin, await integrations.rotate(env, id)) });
    if (id && parts[2] === "test" && m === "POST") return Response.json(await integrations.test(env, id));
  }
  if (parts[0] === "auth" && parts[1] === "requests") {
    if (parts.length === 2 && m === "GET") return Response.json(await auth.pendingRequests(env));
    if (parts[2] && parts[3] === "approve" && m === "POST") {
      const code = await auth.approve(env, parts[2]);
      await publish({ type: "requests" });
      return Response.json({ code });
    }
    if (parts[2] && parts[3] === "reject" && m === "POST") {
      await auth.reject(env, parts[2]);
      await publish({ type: "requests" });
      return Response.json({ ok: true });
    }
  }
  if (parts[0] === "environments") {
    if (parts.length === 1 && m === "GET") return Response.json(await auth.environments(env));
    if (parts.length === 1 && m === "POST") {
      const { name } = (await request.json()) as { name?: unknown };
      const token = await auth.issueApiKey(env, name);
      await publish({ type: "participants" });
      return Response.json({ token });
    }
    if (parts[1] && m === "DELETE") {
      await auth.removeEnvironment(env, parts[1]);
      return Response.json({ ok: true });
    }
  }
  if (parts[0] === "participants" && parts[1]) {
    const p = await db.getParticipant(env.DB, parts[1]);
    if (!p) return bad(404, "no such participant");
    if (parts.length === 2 && m === "PATCH") {
      const { name } = (await request.json()) as { name?: unknown };
      const next = auth.cleanName(name);
      await auth.requireFreeName(env, next, p.id);
      await db.renameParticipant(env.DB, p.id, next);
      await publish({ type: "participants" });
      return Response.json({ ok: true });
    }
    if (parts[2] === "icon" && m === "PUT") {
      const mime = request.headers.get("Content-Type") ?? "";
      if (!mime.startsWith("image/")) return bad(400, "icon must be an image");
      const bytes = await request.arrayBuffer();
      if (bytes.byteLength > MAX_ICON_BYTES) return bad(413, "icon is too large");
      await env.FILES.put(`icons/${p.id}`, bytes, { httpMetadata: { contentType: mime } });
      await db.setParticipantIcon(env.DB, p.id, crypto.randomUUID().slice(0, 8));
      await publish({ type: "participants" });
      return Response.json({ ok: true });
    }
  }
  return undefined;
}

async function api(request: Request, env: Env, session: auth.Session, url: URL, notify: integrations.Notifier): Promise<Response> {
  const parts = url.pathname.split("/").filter(Boolean).slice(1); // after "api"
  const m = request.method;
  const me = session.participant_id;
  const publish = publishTo(env);

  if (session.kind === "client") {
    const r = await clientApi(request, env, parts, url.origin);
    if (r) return r;
  }
  if (parts[0] === "me") {
    const p = await db.getParticipant(env.DB, me);
    return Response.json({ ...participantView(p!), session: session.kind });
  }
  if (parts[0] === "participants" && parts.length === 1) return Response.json((await db.listParticipants(env.DB)).map(participantView));
  if (parts[0] === "participants" && parts[2] === "icon" && m === "GET") {
    const obj = await env.FILES.get(`icons/${parts[1]}`);
    if (!obj) return bad(404, "no icon");
    return new Response(obj.body, { headers: { "Content-Type": obj.httpMetadata?.contentType ?? "image/png", "Cache-Control": "private, max-age=31536000, immutable" } });
  }
  if (parts[0] === "search") return Response.json(await db.searchThreads(env.DB, url.searchParams.get("q") ?? ""));
  if (parts[0] === "threads" && parts.length === 1) {
    if (m === "GET") return Response.json(await db.listThreads(env.DB, (url.searchParams.get("state") as "open" | "closed" | "all") ?? "open"));
    // 画面は最初の投稿の前に添付を上げるため、投稿のないスレッドを先に作れる。
    if (m === "POST") {
      const t = await db.createThread(env.DB, me);
      return Response.json({ thread: t });
    }
  }
  if (parts[0] === "threads" && parts[1]) {
    const thread = await db.getThread(env.DB, parts[1]);
    if (!thread) return bad(404, "no such thread");
    if (parts.length === 2 && m === "GET") {
      const posts = await db.readPosts(env.DB, thread.id, Number(url.searchParams.get("after") ?? 0));
      return Response.json({ thread, posts: await withPrepared(env, posts), reads: await db.readsOf(env.DB, thread.id) });
    }
    if (parts[2] === "reads" && m === "GET") return Response.json(await db.readsOf(env.DB, thread.id));
    if (parts[2] === "posts" && m === "POST") {
      const { body } = (await request.json()) as { body: string };
      if (!body?.trim()) return bad(400, "body is required");
      const p = await db.addPost(env.DB, thread.id, me, body);
      await publish({ type: "post", seq: p.seq, thread_id: thread.id, author: me });
      notify.posted(thread.id, p.seq);
      return Response.json(p);
    }
    const seq = parts[2] === "posts" && parts.length === 4 ? Number(parts[3]) : NaN;
    if (Number.isInteger(seq) && m === "GET") {
      const post = await db.getPost(env.DB, seq);
      if (!post || post.thread_id !== thread.id) return bad(404, "no such post");
      return Response.json((await withPrepared(env, [post]))[0]);
    }
    // 所有者が、誰にも読まれていない自分の投稿を画面から直す。呼びかける相手は変えられない。MCPには直す道具を置かない。
    if (Number.isInteger(seq) && m === "PATCH") {
      const { body } = (await request.json().catch(() => ({}))) as { body?: unknown };
      if (typeof body !== "string" || !body.trim()) return bad(400, "body is required");
      const before = await db.getPost(env.DB, seq);
      if (!before || before.thread_id !== thread.id) return bad(404, "no such post");
      if (before.author !== me || before.author_kind !== "owner") return bad(403, "only the owner's own posts can be edited");
      if (!sameMentions(before.body, body, await db.callableNames(env.DB))) {
        // 読まれた後は、呼びかけの違いより先に、読まれたことを理由にする。
        return (await db.isRead(env.DB, seq)) ? bad(409, "the post has been read and can no longer be edited") : bad(422, "the people mentioned cannot be changed");
      }
      const r = await db.editPost(env.DB, thread.id, seq, me, body);
      if ("refused" in r) {
        if (r.refused === "read") return bad(409, "the post has been read and can no longer be edited");
        if (r.refused === "closed") return bad(409, "the thread is closed");
        return bad(r.refused === "missing" ? 404 : 403, "the post cannot be edited");
      }
      await publish({ type: "edit", seq, thread_id: thread.id });
      return Response.json(r.post);
    }
    if (parts[2] === "state" && m === "POST") {
      const { state } = (await request.json()) as { state: "open" | "closed" };
      if (state !== "open" && state !== "closed") return bad(400, "state must be open or closed");
      if ((await db.setThreadState(env.DB, thread.id, state)) && state === "closed") notify.closed(thread.id);
      await publish({ type: "thread", id: thread.id, state });
      return Response.json({ ok: true });
    }
    if (parts[2] === "attachments" && m === "POST") {
      const name = url.searchParams.get("name") ?? "file";
      const mime = request.headers.get("Content-Type") ?? "application/octet-stream";
      const a = await db.createAttachment(env.DB, thread.id, me, name, mime);
      const obj = await env.FILES.put(a.id, request.body, { httpMetadata: { contentType: mime } });
      await db.finishUpload(env.DB, a.id, obj?.size ?? 0);
      return Response.json({ id: a.id, name, mime, markdown: embedMarkdown(a.id, name, mime) });
    }
  }
  // 画面がカードやプレビューを描くための情報。中身を取らずに、名前・種類・大きさだけを返す。
  if (parts[0] === "attachments" && parts[1] && parts[2] === "info" && m === "GET") {
    const a = await db.getAttachment(env.DB, parts[1]);
    if (!a) return bad(404, "no such attachment");
    return Response.json({ id: a.id, name: a.name, mime: a.mime, size: a.size });
  }
  if (parts[0] === "attachments" && parts[1] && parts.length === 2 && m === "GET") {
    const a = await db.getAttachment(env.DB, parts[1]);
    const obj = a && (await env.FILES.get(a.id));
    if (!a || !obj) return bad(404, "no such attachment");
    // ?download=1 は保存のボタンから来る。Androidのアプリは attachment の指定を見て端末へ保存する。
    // filename= はASCIIしか読まない受け手のための代わりの名前で、正しい名前は filename* で渡す。
    const disposition = url.searchParams.get("download") === "1" ? "attachment" : "inline";
    const asciiName = a.name.replace(/[^\x20-\x7e]|["\\]/g, "_");
    // 添付はエージェントが上げた任意のファイルなので、URLを直接開いてもこのドメインの文書として動かないよう、隔離して返す。
    // sandbox の文書は別の出どころになり、所有者のログイン状態でAPIを呼べない。画像などを画面が読み込むのには影響しない。
    return new Response(obj.body, {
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

// MCP Tasks（io.modelcontextprotocol/tasks）の待ち。宣言したクライアントには、wait_for_events をすぐに task で返す。
// 投稿の有無は tasks/get のたびにD1で確かめるので、Worker側に状態を持たない。
async function tasksIntercept(env: Env, me: string, body: unknown): Promise<Response | undefined> {
  const msg = body as { jsonrpc?: string; id?: string | number; method?: string; params?: Record<string, any> };
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || msg.id === undefined) return undefined;
  const reply = (result: unknown) => Response.json({ jsonrpc: "2.0", id: msg.id, result });
  const pollIntervalMs = Number(env.TASK_POLL_MS ?? 5000);
  const iso = (ms: number) => new Date(ms).toISOString();
  const taskState = (t: db.TaskRow, resultType: "task" | "complete") => ({
    resultType,
    taskId: t.id,
    status: t.status,
    statusMessage: t.status === "working" ? "Waiting for a mention" : undefined,
    createdAt: iso(t.created_at),
    lastUpdatedAt: iso(t.updated_at),
    ttlMs: null,
    pollIntervalMs,
  });

  if (msg.method === "tools/call" && msg.params?.name === "wait_for_events") {
    const declared = msg.params?._meta?.["io.modelcontextprotocol/clientCapabilities"]?.extensions?.[TASKS_EXT];
    if (!declared) return undefined;
    const args = msg.params.arguments ?? {};
    const after = typeof args.after === "number" ? args.after : await db.latestSeq(env.DB);
    const t = await db.createTask(env.DB, me, after, typeof args.thread === "string" ? args.thread : null);
    return reply(taskState(t, "task"));
  }
  if (msg.method === "tasks/get" || msg.method === "tasks/cancel") {
    const t = await db.getTask(env.DB, String(msg.params?.taskId ?? ""));
    if (!t || t.participant !== me) return Response.json({ jsonrpc: "2.0", id: msg.id, error: { code: -32602, message: "Unknown task" } });
    if (msg.method === "tasks/cancel") {
      await db.settleTask(env.DB, t.id, "cancelled", undefined);
      return reply({});
    }
    if (t.status === "working") {
      const mentions = await db.mentionsFor(env.DB, me, t.after_seq, t.thread_id ?? undefined);
      if (mentions.length > 0) {
        await db.settleTask(env.DB, t.id, "completed", eventsResult(mentions, t.after_seq));
        return tasksIntercept(env, me, body);
      }
      return reply(taskState(t, "complete"));
    }
    return reply({ ...taskState(t, "complete"), statusMessage: undefined, result: t.result ? JSON.parse(t.result) : undefined });
  }
  return undefined;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const notify = integrations.notifier(env, (p) => ctx.waitUntil(p), url.origin);

    // 一度だけ使えるURLへの添付の書き込み。エージェントが curl -T で上げる。
    const up = url.pathname.match(/^\/api\/uploads\/([\w]+)$/);
    if (up && request.method === "PUT") {
      const a = await db.getAttachment(env.DB, up[1]);
      if (!a || !a.upload_token || a.upload_token !== url.searchParams.get("token")) return bad(403, "invalid upload token");
      const obj = await env.FILES.put(a.id, request.body, { httpMetadata: { contentType: a.mime } });
      await db.finishUpload(env.DB, a.id, obj?.size ?? 0);
      return Response.json({ id: a.id, size: obj?.size ?? 0 });
    }

    // パスキーはこのドメインに結び付くため、アプリがこのドメインのパスキーを使ってよいことを示す。
    if (url.pathname === "/.well-known/assetlinks.json") {
      if (!env.ANDROID_CERT_SHA256) return bad(404, "not found");
      return Response.json(
        [
          {
            relation: ["delegate_permission/common.get_login_creds"],
            target: { namespace: "android_app", package_name: androidApp.packageName, sha256_cert_fingerprints: [env.ANDROID_CERT_SHA256] },
          },
        ],
        { headers: { "Cache-Control": "public, max-age=3600" } },
      );
    }

    try {
      // 連携からの知らせの受け口。URLの後ろの部分が秘密なので、ログイン状態は見ない。
      const hook = url.pathname.match(/^\/hooks\/([\w-]+)$/);
      if (hook && request.method === "POST") {
        const p = await integrations.receive(env, hook[1], (await request.json().catch(() => ({}))) as Record<string, unknown>);
        return Response.json({ seq: p.seq });
      }
      const pub = url.pathname.startsWith("/api/auth/") ? await publicAuth(request, env, url.pathname) : undefined;
      if (pub) return pub;
      const session = await auth.sessionOf(env, request);
      const me = session?.participant_id;

      // 画面へ出来事を流す。ブラウザはCookieで、エージェントは見出しのトークンで繋ぐ。
      if (url.pathname === "/api/feed") {
        if (!session) return bad(401, "unauthorized");
        return hubOf(env.HUB).fetch(request);
      }
      if (url.pathname.startsWith("/api/")) {
        if (!session) return bad(401, "unauthorized");
        return await api(request, env, session, url, notify);
      }
      if (url.pathname === "/mcp") return await mcp(request, env, me, url, notify);
    } catch (e) {
      if (e instanceof auth.AuthError) return bad(e.status, e.message);
      throw e;
    }
    return bad(404, "not found");
  },
};

async function mcp(request: Request, env: Env, me: string | undefined, url: URL, notify: integrations.Notifier): Promise<Response> {
  if (!me) return bad(401, "unauthorized");
  let body: unknown;
  let text: string | undefined;
  if (request.method === "POST") {
    text = await request.text();
    try {
      body = JSON.parse(text);
    } catch {}
    const intercepted = await tasksIntercept(env, me, body);
    if (intercepted) return intercepted;
  }
  // ローカルの受け口は ?host=local で繋ぎ、手元で扱う道具とファイルから読む引数を一覧で受け取る。
  const host = url.searchParams.get("host") ?? "remote";
  if (host !== "remote" && host !== "local") return bad(400, "host must be remote or local");
  const handler = createMcpHandler(() => buildMcpServer(env, me, url.origin, notify, host), { onerror: (e) => console.error("mcp", e) });
  return handler.fetch(text === undefined ? request : new Request(request, { body: text }), body === undefined ? undefined : { parsedBody: body });
}
