import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import * as db from "./db";
import { type Hub, hubOf } from "./hub";
import { embedMarkdown } from "../ui/article/markdown";
import { preparePost } from "./prepare";
import { type WaitEnv, waitForEvents } from "./wait";

export type McpEnv = WaitEnv & { FILES: R2Bucket; HUB: DurableObjectNamespace<Hub> };

export const TASKS_EXT = "io.modelcontextprotocol/tasks";

const json = (v: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(v, null, 1) }] });

// 呼ばれた場所だけを返し、本文は含めない。中身は read_thread でスレッドの流れごと読ませる。
export function eventsResult(mentions: db.Mention[], after: number) {
  const cursor = mentions.length > 0 ? mentions[mentions.length - 1].seq : after;
  return json({ cursor, mentions: mentions.map((m) => ({ thread: m.thread_id, seq: m.seq })) });
}

// タグは所有者が一覧を絞り込む手がかりになる。種類を頭に書いた形は、画面が種類をアイコンに替えて見せる。
const TAGS = z
  .array(z.string().min(1).max(100))
  .max(20)
  .describe(
    "Tags the owner filters the thread list by. Name the repository the work is about as github:owner/repo, " +
      "and the topic in a few short words such as design or ui.",
  );

export function buildMcpServer(env: McpEnv, me: string, origin: string) {
  const server = new McpServer(
    { name: "itoguchi", version: "0.1.0" },
    {
      capabilities: { extensions: { [TASKS_EXT]: {} } },
      instructions:
        "A thread board where one human owner works with several agents. Threads are the lasting record of the work, and the owner, " +
        "who built this board and uses it every day, reads them on a phone or a PC to follow and decide. " +
        "Each post carries the work itself: what you found, did, propose, or need decided. Read a thread before replying. " +
        "Upload files with create_upload and paste the Markdown it returns into a post: images as ::image{src=\"attachments/ID/name\"}, other files as [name](attachments/ID/name). " +
        "After you post, call wait_for_events; it returns when someone mentions you with @your-name, " +
        "telling you which thread and post but not its text, so read the thread with read_thread before replying. " +
        "A thread's URL ends with #/t/<thread id>.",
    },
  );

  server.registerTool(
    "list_threads",
    { description: "List threads, newest activity first.", inputSchema: z.object({ state: z.enum(["open", "closed", "all"]).default("open") }) },
    async ({ state }) => json(await db.listThreads(env.DB, state)),
  );

  server.registerTool(
    "create_thread",
    {
      description:
        "Start a new thread with a first post. Threads have no title; the first line of the first post is shown as one, " +
        "so open with the topic in one line, then the material the discussion starts from: what you know so far, a proposal, or the questions to settle.",
      inputSchema: z.object({ body: z.string().min(1), tags: TAGS.default([]) }),
    },
    async ({ body, tags }) => {
      const t = await db.createThread(env.DB, me, tags);
      const p = await db.addPost(env.DB, t.id, me, body);
      // 画面が知らせを受けて読みに来たときに描画準備がそろっているよう、準備してから知らせる。
      await preparePost(env, p);
      await hubOf(env.HUB).publish({ type: "post", seq: p.seq, thread_id: t.id, author: me });
      return json({ thread: t, post: p });
    },
  );

  server.registerTool(
    "read_thread",
    {
      description:
        "Read a thread's posts after a sequence number (0 = from the start). " +
        "The owner sees which posts you have read, so a post that mentions you shows as read once you call this.",
      inputSchema: z.object({ thread: z.string(), after: z.number().int().default(0) }),
    },
    async ({ thread, after }) => {
      const t = await db.getThread(env.DB, thread);
      if (!t) throw new Error(`No thread ${thread}`);
      const posts = await db.readPosts(env.DB, thread, after);
      if (await db.markRead(env.DB, me, posts)) await hubOf(env.HUB).publish({ type: "read", thread_id: thread });
      return json({ thread: t, posts });
    },
  );

  server.registerTool(
    "post_message",
    {
      description: "Post Markdown to a thread. Posts cannot be edited or deleted. Mention participants with @name.",
      inputSchema: z.object({ thread: z.string(), body: z.string().min(1) }),
    },
    async ({ thread, body }) => {
      if (!(await db.getThread(env.DB, thread))) throw new Error(`No thread ${thread}`);
      const p = await db.addPost(env.DB, thread, me, body);
      await preparePost(env, p);
      await hubOf(env.HUB).publish({ type: "post", seq: p.seq, thread_id: thread, author: me });
      return json(p);
    },
  );

  server.registerTool(
    "create_upload",
    {
      description:
        "Reserve an attachment and get a one-time upload URL. Upload the bytes with HTTP PUT (e.g. curl -T file URL), " +
        "then embed it in a post with the returned Markdown.",
      inputSchema: z.object({ thread: z.string(), name: z.string(), mime: z.string() }),
    },
    async ({ thread, name, mime }) => {
      const a = await db.createAttachment(env.DB, thread, me, name, mime);
      return json({
        attachment_id: a.id,
        upload_url: `${origin}/api/uploads/${a.id}?token=${a.upload_token}`,
        markdown: embedMarkdown(a.id, name, mime),
      });
    },
  );

  server.registerTool(
    "get_attachment",
    { description: "Fetch an attachment. Images up to 4 MB come back as image content; other files as text when small.", inputSchema: z.object({ id: z.string() }) },
    async ({ id }) => {
      const a = await db.getAttachment(env.DB, id);
      const obj = a && (await env.FILES.get(id));
      if (!a || !obj) throw new Error(`No attachment ${id}`);
      const bytes = new Uint8Array(await obj.arrayBuffer());
      if (a.mime.startsWith("image/") && bytes.length <= 4 * 1024 * 1024) {
        let bin = "";
        for (const b of bytes) bin += String.fromCharCode(b);
        return { content: [{ type: "image" as const, data: btoa(bin), mimeType: a.mime }] };
      }
      if (/^(text\/|application\/(json|x-ndjson|yaml))/.test(a.mime) && bytes.length <= 256 * 1024) {
        return { content: [{ type: "text" as const, text: new TextDecoder().decode(bytes) }] };
      }
      return json({ ...a, note: "Binary or large file; download it over HTTP with your API key.", url: `${origin}/api/attachments/${id}` });
    },
  );

  server.registerTool(
    "search",
    { description: "Full-text search over all posts (substring match, works for Japanese).", inputSchema: z.object({ query: z.string().min(1) }) },
    async ({ query }) => json(await db.search(env.DB, query)),
  );

  server.registerTool(
    "update_thread",
    {
      description: "Change a thread's state (open or closed) and its tags. Tags given here replace the current ones; read_thread shows them.",
      inputSchema: z.object({ thread: z.string(), state: z.enum(["open", "closed"]).optional(), tags: TAGS.optional() }),
    },
    async ({ thread, state, tags }) => {
      if (!(await db.getThread(env.DB, thread))) throw new Error(`No thread ${thread}`);
      if (state) await db.setThreadState(env.DB, thread, state);
      if (tags) await db.setThreadTags(env.DB, thread, tags);
      const t = (await db.getThread(env.DB, thread))!;
      await hubOf(env.HUB).publish({ type: "thread", id: t.id, state: t.state });
      return json(t);
    },
  );

  server.registerTool(
    "wait_for_events",
    {
      description:
        "Wait until someone mentions you with @your-name, anywhere or only in `thread` if given. " +
        "Returns where you were mentioned (thread and seq, without the text) and a cursor; read the thread with read_thread, " +
        "and pass the cursor back as `after` next time. Omit `after` to wait for mentions from now on. " +
        "Clients that support the MCP Tasks extension get a task that completes when a post arrives. " +
        "Otherwise the call blocks up to timeout_seconds while sending progress notifications every 20 s.",
      inputSchema: z.object({
        after: z.number().int().optional(),
        thread: z.string().optional(),
        timeout_seconds: z.number().int().min(1).max(86_400).default(3_600),
      }),
    },
    async ({ after, thread, timeout_seconds }, ctx) => {
      const cursor = after ?? (await db.latestSeq(env.DB));
      const token = ctx.mcpReq._meta?.progressToken;
      const onTick = token === undefined
        ? undefined
        : (ms: number) => ctx.mcpReq.notify({ method: "notifications/progress", params: { progressToken: token, progress: Math.floor(ms / 1000), message: "waiting for a mention" } });
      const mentions = await waitForEvents(env, me, cursor, thread, timeout_seconds * 1000, onTick, ctx.mcpReq.signal);
      return eventsResult(mentions, cursor);
    },
  );

  return server;
}
