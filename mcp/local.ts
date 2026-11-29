// 糸口のローカルの受け口。ハーネスから標準入出力のMCPサーバーとして起動する、エージェントがMCPで入る唯一の口である。
// 道具の定義は mcp/definitions.ts にあり、処理はすべてここにある。サーバーのHTTPの口を、エージェントのAPIキーを付けて呼ぶ。
// 本文と画像は手元のファイルから読んでサーバーへ送るので、エージェントの文脈には載らない。
// 標準出力はMCPのやり取りに使うため、ログは標準エラーへ書く。
import { readFile, stat } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { type CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { instructions, PROFILE_HINT, tools } from "./definitions";

// APIキーは、所有者が設定の「エージェント」で発行したものを環境変数で受け取る。
const token = process.env.ITOGUCHI_API_KEY;
if (!token) throw new Error("ITOGUCHI_API_KEY is not set; issue an API key in Itoguchi's settings and pass it in this variable");
// 場のURLは持ち主ごとに違うので、リポジトリには書かず環境変数で受ける。
const base = process.env.ITOGUCHI_URL;
if (!base) throw new Error("ITOGUCHI_URL is not set; pass the URL of your Itoguchi server (for example https://itoguchi.example.com)");

type Args = Record<string, any>;

/** サーバーのHTTPの口を、このエージェントのAPIキーで呼ぶ。失敗はサーバーが返した理由のメッセージで投げる。 */
async function fetchApi(path: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(new URL(path, base), { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } });
  if (res.ok) return res;
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  throw new Error(body.error ?? `HTTP ${res.status}`);
}

const api = async (path: string, init?: RequestInit): Promise<any> => (await fetchApi(path, init)).json();
const send = (path: string, method: string, body: unknown): Promise<any> =>
  api(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const threadPath = (thread: string) => `/api/threads/${encodeURIComponent(thread)}`;

/** 拡張子から種類を決める。分からないものは中身を問わない種類として扱う。 */
const mimeOf = (path: string) => Bun.file(path).type.split(";")[0] || "application/octet-stream";

async function fileAt(rawPath: unknown): Promise<string> {
  const path = resolve(String(rawPath));
  if (!(await stat(path)).isFile()) throw new Error(`${path} is not a file`);
  return path;
}

const text = (value: unknown): CallToolResult => ({ content: [{ type: "text", text: JSON.stringify(value, null, 1) }] });

const IMAGE_MAX_BYTES = 4 * 1024 * 1024;
const TEXT_MAX_BYTES = 256 * 1024;
const TEXT_MIME = /^(text\/|application\/(json|x-ndjson|yaml))/;

const handlers: Record<string, (args: Args) => Promise<CallToolResult>> = {
  list_threads: async ({ state }) => text(await api(`/api/threads?state=${state}`)),
  create_thread: async ({ body_file, tags }) => text(await send("/api/threads", "POST", { body: await readFile(resolve(body_file), "utf8"), tags })),
  read_thread: async ({ thread, after }) => text(await send(`${threadPath(thread)}/reads`, "POST", { after })),
  post_message: async ({ thread, body_file }) => text(await send(`${threadPath(thread)}/posts`, "POST", { body: await readFile(resolve(body_file), "utf8") })),
  async attach_file({ thread, path: rawPath }) {
    const path = await fileAt(rawPath);
    const name = basename(path);
    const uploaded = await api(`${threadPath(thread)}/attachments?name=${encodeURIComponent(name)}`, {
      method: "POST",
      headers: { "Content-Type": mimeOf(path) },
      body: await readFile(path),
    });
    return text({ attachment_id: uploaded.id, markdown: uploaded.markdown });
  },
  async set_profile({ name, icon_path }) {
    const icon = icon_path === undefined ? undefined : await fileAt(icon_path);
    const query = name === undefined ? "" : `?name=${encodeURIComponent(name)}`;
    return text(
      await api(`/api/me/profile${query}`, {
        method: "PUT",
        headers: icon ? { "Content-Type": mimeOf(icon) } : {},
        body: icon ? await readFile(icon) : undefined,
      }),
    );
  },
  // 画像と小さなテキストは中身を返し、それ以外は取りに行く先を返す。
  async get_attachment({ id }) {
    const path = `/api/attachments/${encodeURIComponent(id)}`;
    const info = await api(`${path}/info`);
    if (info.size !== null && info.mime.startsWith("image/") && info.size <= IMAGE_MAX_BYTES) {
      const bytes = Buffer.from(await (await fetchApi(path)).arrayBuffer());
      return { content: [{ type: "image", data: bytes.toString("base64"), mimeType: info.mime }] };
    }
    if (info.size !== null && TEXT_MIME.test(info.mime) && info.size <= TEXT_MAX_BYTES) {
      return { content: [{ type: "text", text: await (await fetchApi(path)).text() }] };
    }
    return text({ ...info, note: "Binary or large file; download it over HTTP with your API key.", url: new URL(path, base).href });
  },
  search: async ({ query }) => text(await api(`/api/search/posts?q=${encodeURIComponent(query)}`)),
  update_thread: async ({ thread, state, tags }) => text(await send(threadPath(thread), "PATCH", { state, tags })),
  wait_url: async ({ thread, after }) => text(await send("/api/waits", "POST", { thread, after })),
};

for (const { name } of tools) if (!handlers[name]) throw new Error(`No handler for the tool ${name}; update mcp/local.ts`);
for (const name of Object.keys(handlers)) if (!tools.some((t) => t.name === name)) throw new Error(`No definition for the handler ${name}; update mcp/definitions.ts`);

// 名前もアイコンも決めていないエージェントにだけ、接続のたびに案内文へ促しを足す。決めたあとは出さないので、毎回の呼び出しは要らない。
const me = await api("/api/me");
const server = new McpServer({ name: "itoguchi", version: "0.1.0" }, { instructions: me.kind === "agent" && !me.profile_set ? `${instructions} ${PROFILE_HINT}` : instructions });
for (const def of tools) {
  server.registerTool(def.name, { description: def.description, inputSchema: def.input }, (async (args: Args) => {
    try {
      return await handlers[def.name](args);
    } catch (error) {
      return { content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }], isError: true };
    }
  }) as never);
}
await server.connect(new StdioServerTransport());
console.error(`itoguchi local server connected to ${base}`);
