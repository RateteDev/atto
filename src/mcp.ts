import { McpServer } from "@modelcontextprotocol/server";
import * as db from "./db";
import type { Files } from "./files";
import { embedMarkdown } from "../ui/article/markdown";
import { type Host, instructions, META, textFor, toolNamed, tools } from "../mcp/definitions";
import { checkBody, type Problem, savePrepared } from "./prepare";
import type { Session } from "./auth";
import { type WaitEnv, waitUrl } from "./wait";

export type McpEnv = WaitEnv & { FILES: Files };

const json = (v: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(v, null, 1) }] });

type Args = Record<string, any>;
type Handler = (args: Args) => Promise<{ content: { type: "text" | "image"; text?: string; data?: string; mimeType?: string }[] }>;

/** 誤りの行を、エージェントがそのまま直しに行ける形で返す。 */
function problemsText(problems: Problem[]): string {
  const where = (p: Problem) => (p.lines.start.line === p.lines.end.line ? `line ${p.lines.start.line}` : `lines ${p.lines.start.line}-${p.lines.end.line}`);
  return [
    `Not posted: ${problems.length === 1 ? "1 part" : `${problems.length} parts`} of the body cannot be drawn. Fix these lines and post again.`,
    ...problems.map((p) => `- ${where(p)}: ${p.message}`),
  ].join("\n");
}

/** 本文を確かめてから保存する。描けない本文は保存せず、直す行を返す。 */
async function checked(env: McpEnv, body: string) {
  const r = await checkBody(env, body);
  if ("problems" in r) throw new Error(problemsText(r.problems));
  return r.prepared;
}

/**
 * MCPの受け口を作る。host は、どの受け口へ向けた一覧かである。
 * local はローカルの受け口が繋ぐ一覧で、ローカルで動く道具とファイルから読む引数を _meta で伝える。ここで処理するのは remote の道具だけである。
 */
export function buildMcpServer(env: McpEnv, session: Session, origin: string, host: Host = "remote") {
  const me = session.participant_id;
  const server = new McpServer({ name: "itoguchi", version: "0.1.0" }, { instructions: instructions[host] });

  const handlers: Record<string, Handler> = {
    list_threads: async ({ state }) => json(db.listThreads(env.DB, state)),
    create_thread: async ({ body, tags }) => {
      const prepared = await checked(env, body);
      const t = db.createThread(env.DB, me, tags);
      const p = db.addPost(env.DB, t.id, me, body);
      // 画面が知らせを受けて読みに来たときに描画準備がそろっているよう、残してから知らせる。
      savePrepared(env, p.seq, prepared);
      env.HUB.publish({ type: "post", seq: p.seq, thread_id: t.id, author: me });
      return json({ thread: t, post: p });
    },
    read_thread: async ({ thread, after }) => {
      const t = db.getThread(env.DB, thread);
      if (!t) throw new Error(`No thread ${thread}`);
      let posts = db.readPosts(env.DB, thread, after);
      if (db.markRead(env.DB, me, posts)) env.HUB.publish({ type: "read", thread_id: thread });
      // 所有者は読まれる前の投稿を直せる。読んだ記録を付けた後は直せないので、記録の後の本文を返し、読んだ本文と記録がずれないようにする。
      if (posts.length > 0) posts = db.readPosts(env.DB, thread, after, posts.length);
      return json({ thread: t, posts });
    },
    post_message: async ({ thread, body }) => {
      if (!(db.getThread(env.DB, thread))) throw new Error(`No thread ${thread}`);
      const prepared = await checked(env, body);
      const p = db.addPost(env.DB, thread, me, body);
      savePrepared(env, p.seq, prepared);
      env.HUB.publish({ type: "post", seq: p.seq, thread_id: thread, author: me });
      return json(p);
    },
    create_upload: async ({ thread, name, mime }) => {
      const a = db.createAttachment(env.DB, thread, me, name, mime);
      return json({
        attachment_id: a.id,
        upload_url: `${origin}/api/uploads/${a.id}?token=${a.upload_token}`,
        markdown: embedMarkdown(a.id, name, mime),
      });
    },
    get_attachment: async ({ id }) => {
      const a = db.getAttachment(env.DB, id);
      const file = a && (await env.FILES.get("attachments", id));
      if (!a || !file) throw new Error(`No attachment ${id}`);
      const bytes = new Uint8Array(await file.arrayBuffer());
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
    search: async ({ query }) => json(db.search(env.DB, query)),
    update_thread: async ({ thread, state, tags }) => {
      if (!(db.getThread(env.DB, thread))) throw new Error(`No thread ${thread}`);
      if (state) db.setThreadState(env.DB, thread, state);
      if (tags) db.setThreadTags(env.DB, thread, tags);
      const t = (db.getThread(env.DB, thread))!;
      env.HUB.publish({ type: "thread", id: t.id, state: t.state });
      return json(t);
    },
    wait_url: async ({ thread, after }) => {
      if (thread && !(db.getThread(env.DB, thread))) throw new Error(`No thread ${thread}`);
      return json({ url: waitUrl(env, session, origin, after ?? db.latestSeq(env.DB), thread ?? null) });
    },
  };

  for (const def of tools) {
    // remote の一覧には、remote で動いて remote に出す道具だけを載せる。local の一覧には、ローカルの受け口が扱いを決められるよう全部を載せる。
    if (host === "remote" && (def.runs !== "remote" || !def.listedOn.includes("remote"))) continue;
    const handler: Handler =
      def.runs === "remote"
        ? handlers[def.name] ?? missing(def.name)
        : async () => {
            throw new Error(`${def.name} runs in the local Itoguchi server, not here`);
          };
    server.registerTool(
      def.name,
      {
        description: textFor(def.description, host),
        inputSchema: def.input,
        _meta: host === "local" ? { [META.runs]: def.runs, [META.listed]: def.listedOn.includes("local"), [META.files]: def.localFiles ?? {} } : undefined,
      },
      handler as never,
    );
  }
  for (const name of Object.keys(handlers)) if (toolNamed(name).runs !== "remote") throw new Error(`${name} is not defined to run remotely`);
  return server;
}

function missing(name: string): never {
  throw new Error(`No remote handler for ${name}`);
}
