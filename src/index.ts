import { createMcpHandler } from "@modelcontextprotocol/server";
import * as db from "./db";
import { Hub, hubOf } from "./hub";
import { buildMcpServer, eventsResult, TASKS_EXT } from "./mcp";

export { Hub };

type Env = { DB: D1Database; FILES: R2Bucket; HUB: DurableObjectNamespace<Hub>; API_KEYS: string; PROFILES?: string; TASK_POLL_MS?: string };
type Profile = { name: string; display_name: string; avatar: string | null; kind: "human" | "agent" };

// 参加者の表示名とアイコン。試作では環境変数のJSON（名前→設定）で持ち、本番ではD1に持つ。
function participants(env: Env): Profile[] {
  const names = [...new Set(Object.values(JSON.parse(env.API_KEYS) as Record<string, string>))];
  const set = env.PROFILES ? (JSON.parse(env.PROFILES) as Record<string, Partial<Profile>>) : {};
  return names.map((name) => ({ name, display_name: set[name]?.display_name ?? name, avatar: set[name]?.avatar ?? null, kind: set[name]?.kind ?? "agent" }));
}

// 試作ではAPI_KEYを環境変数のJSON（キー→参加者名）で持つ。本番ではD1にハッシュで持つ。
function participantOf(env: Env, key: string | null | undefined): string | undefined {
  if (!key) return undefined;
  return (JSON.parse(env.API_KEYS) as Record<string, string>)[key];
}

const bad = (status: number, message: string) => Response.json({ error: message }, { status });

async function api(request: Request, env: Env, me: string, url: URL): Promise<Response> {
  const parts = url.pathname.split("/").filter(Boolean).slice(1); // after "api"
  const m = request.method;
  const publish = (f: Parameters<Hub["publish"]>[0]) => hubOf(env.HUB).publish(f);

  if (parts[0] === "me") return Response.json({ name: me });
  if (parts[0] === "participants") return Response.json(participants(env));
  if (parts[0] === "search") return Response.json(await db.search(env.DB, url.searchParams.get("q") ?? ""));
  if (parts[0] === "projects" && parts.length === 1) {
    if (m === "GET") return Response.json(await db.listProjects(env.DB));
    if (m === "PUT") {
      const { names } = (await request.json()) as { names?: unknown };
      if (!Array.isArray(names) || names.some((n) => typeof n !== "string" || !n.trim())) return bad(400, "names must be an array of non-empty strings");
      await db.replaceProjects(env.DB, [...new Set(names.map((n: string) => n.trim()))]);
      return Response.json({ ok: true });
    }
  }
  if (parts[0] === "threads" && parts.length === 1) {
    if (m === "GET") return Response.json(await db.listThreads(env.DB, (url.searchParams.get("state") as "open" | "closed" | "all") ?? "open"));
    // 画面は最初の投稿の前に添付を上げるため、投稿のないスレッドを先に作れる。
    if (m === "POST") {
      const { project } = (await request.json()) as { project?: string };
      if (!project?.trim()) return bad(400, "project is required");
      const t = await db.createThread(env.DB, project.trim(), me);
      return Response.json({ thread: t });
    }
  }
  if (parts[0] === "threads" && parts[1]) {
    const thread = await db.getThread(env.DB, parts[1]);
    if (!thread) return bad(404, "no such thread");
    if (parts.length === 2 && m === "GET") {
      return Response.json({ thread, posts: await db.readPosts(env.DB, thread.id, Number(url.searchParams.get("after") ?? 0)) });
    }
    if (parts[2] === "posts" && m === "POST") {
      const { body } = (await request.json()) as { body: string };
      if (!body?.trim()) return bad(400, "body is required");
      const p = await db.addPost(env.DB, thread.id, me, body);
      await publish({ type: "post", seq: p.seq, thread_id: thread.id, author: me });
      return Response.json(p);
    }
    if (parts[2] === "state" && m === "POST") {
      const { state } = (await request.json()) as { state: "open" | "closed" };
      await db.setThreadState(env.DB, thread.id, state);
      await publish({ type: "thread", id: thread.id, state });
      return Response.json({ ok: true });
    }
    if (parts[2] === "attachments" && m === "POST") {
      const name = url.searchParams.get("name") ?? "file";
      const mime = request.headers.get("Content-Type") ?? "application/octet-stream";
      const a = await db.createAttachment(env.DB, thread.id, me, name, mime);
      const obj = await env.FILES.put(a.id, request.body, { httpMetadata: { contentType: mime } });
      await db.finishUpload(env.DB, a.id, obj?.size ?? 0);
      return Response.json({ id: a.id, name, mime, markdown: mime.startsWith("image/") ? `![${name}](attachment:${a.id})` : `[${name}](attachment:${a.id})` });
    }
  }
  if (parts[0] === "attachments" && parts[1] && m === "GET") {
    const a = await db.getAttachment(env.DB, parts[1]);
    const obj = a && (await env.FILES.get(a.id));
    if (!a || !obj) return bad(404, "no such attachment");
    return new Response(obj.body, {
      headers: { "Content-Type": a.mime, "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(a.name)}`, "Cache-Control": "private, max-age=31536000, immutable" },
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
    statusMessage: t.status === "working" ? "Waiting for a new post" : undefined,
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
      const posts = await db.eventsFor(env.DB, me, t.after_seq, t.thread_id ?? undefined);
      if (posts.length > 0) {
        await db.settleTask(env.DB, t.id, "completed", eventsResult(posts, t.after_seq));
        return tasksIntercept(env, me, body);
      }
      return reply(taskState(t, "complete"));
    }
    return reply({ ...taskState(t, "complete"), statusMessage: undefined, result: t.result ? JSON.parse(t.result) : undefined });
  }
  return undefined;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // 一度だけ使えるURLへの添付の書き込み。エージェントが curl -T で上げる。
    const up = url.pathname.match(/^\/api\/uploads\/([\w]+)$/);
    if (up && request.method === "PUT") {
      const a = await db.getAttachment(env.DB, up[1]);
      if (!a || !a.upload_token || a.upload_token !== url.searchParams.get("token")) return bad(403, "invalid upload token");
      const obj = await env.FILES.put(a.id, request.body, { httpMetadata: { contentType: a.mime } });
      await db.finishUpload(env.DB, a.id, obj?.size ?? 0);
      return Response.json({ id: a.id, size: obj?.size ?? 0 });
    }

    // 画面へ出来事を流す。ブラウザのWebSocketは見出しを付けられないので、キーを問い合わせに載せる。
    if (url.pathname === "/api/feed") {
      if (!participantOf(env, url.searchParams.get("key"))) return bad(401, "unauthorized");
      return hubOf(env.HUB).fetch(request);
    }

    const me = participantOf(env, request.headers.get("Authorization")?.replace(/^Bearer\s+/i, ""));
    if (url.pathname.startsWith("/api/")) {
      if (!me) return bad(401, "unauthorized");
      return api(request, env, me, url);
    }
    if (url.pathname === "/mcp") {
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
      const handler = createMcpHandler(() => buildMcpServer(env, me, url.origin), { onerror: (e) => console.error("mcp", e) });
      return handler.fetch(text === undefined ? request : new Request(request, { body: text }), body === undefined ? undefined : { parsedBody: body });
    }
    return bad(404, "not found");
  },
};
