// 糸口のローカルの受け口。ハーネスから標準入出力のMCPサーバーとして起動する。
// 道具の一覧と説明はサーバーの local 向けの一覧から受け取り、手元で動く道具とファイルから読む引数だけをここで扱う。
// 標準出力はMCPのやり取りに使うため、ログは標準エラーへ書く。
import { readFile, stat } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { type CallToolResult, Server, type Tool } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { LOCAL_FILE_SUFFIX, META } from "./definitions";

// APIキーは、所有者が設定の「エージェント」で発行したものを環境変数で受け取る。
const token = process.env.ITOGUCHI_API_KEY;
if (!token) throw new Error("ITOGUCHI_API_KEY is not set; issue an API key in Itoguchi's settings and pass it in this variable");
// 場のURLは持ち主ごとに違うので、リポジトリには書かず環境変数で受ける。
const base = process.env.ITOGUCHI_URL;
if (!base) throw new Error("ITOGUCHI_URL is not set; pass the URL of your Itoguchi server (for example https://itoguchi.example.com)");

const remote = new Client({ name: "itoguchi-local", version: "0.1.0" });
await remote.connect(
  new StreamableHTTPClientTransport(new URL("/mcp", base), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }),
);

type Args = Record<string, unknown>;

/** サーバーのHTTPの口を、このエージェントのAPIキーで呼ぶ。 */
async function api(path: string, init: RequestInit): Promise<unknown> {
  const res = await fetch(new URL(path, base), { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } });
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body;
}

/** 拡張子から種類を決める。分からないものは中身を問わない種類として扱う。 */
const mimeOf = (path: string) => Bun.file(path).type.split(";")[0] || "application/octet-stream";

async function fileAt(rawPath: unknown): Promise<string> {
  const path = resolve(String(rawPath));
  if (!(await stat(path)).isFile()) throw new Error(`${path} is not a file`);
  return path;
}

const text = (value: unknown): CallToolResult => ({ content: [{ type: "text", text: JSON.stringify(value, null, 1) }] });

/** 手元で動く道具の処理。定義はサーバーの一覧にあり、ここには処理だけを置く。 */
const localHandlers: Record<string, (args: Args) => Promise<CallToolResult>> = {
  async attach_file(args) {
    const path = await fileAt(args.path);
    const name = basename(path);
    const uploaded = (await api(`/api/threads/${encodeURIComponent(String(args.thread))}/attachments?name=${encodeURIComponent(name)}`, {
      method: "POST",
      headers: { "Content-Type": mimeOf(path) },
      body: await readFile(path),
    })) as { id: string; markdown: string };
    return text({ attachment_id: uploaded.id, markdown: uploaded.markdown });
  },
  // 画像の中身はこのプロセスがサーバーへ送るので、エージェントの文脈には載らない。
  async set_profile(args) {
    const icon = args.icon_path === undefined ? undefined : await fileAt(args.icon_path);
    const query = args.name === undefined ? "" : `?name=${encodeURIComponent(String(args.name))}`;
    return text(
      await api(`/api/me/profile${query}`, {
        method: "PUT",
        headers: icon ? { "Content-Type": mimeOf(icon) } : {},
        body: icon ? await readFile(icon) : undefined,
      }),
    );
  },
};

type Listed = { tool: Tool; runs: string; files: Record<string, string> };
const listed = new Map<string, Listed>();
for (const tool of (await remote.listTools()).tools) {
  const meta = tool._meta ?? {};
  const runs = String(meta[META.runs]);
  if (runs === "local" && !localHandlers[tool.name]) {
    throw new Error(`Itoguchi defines the local tool ${tool.name}, which this local server does not have; update it`);
  }
  const files = (meta[META.files] ?? {}) as Record<string, string>;
  listed.set(tool.name, { tool: withLocalFiles(tool, files), runs, files });
}
for (const name of Object.keys(localHandlers)) {
  if (!listed.has(name)) throw new Error(`Itoguchi no longer defines the local tool ${name}; update this local server`);
}

/** ファイルから読む引数を、`<引数>_file` のパスの引数に置き換えた定義にする。 */
function withLocalFiles(tool: Tool, files: Record<string, string>): Tool {
  const { _meta, ...rest } = tool;
  const schema = structuredClone(rest.inputSchema) as { properties?: Record<string, unknown>; required?: string[] };
  for (const [param, description] of Object.entries(files)) {
    if (!schema.properties?.[param]) throw new Error(`${tool.name} has no parameter ${param} to read from a file`);
    delete schema.properties[param];
    schema.properties[param + LOCAL_FILE_SUFFIX] = { type: "string", description };
    schema.required = schema.required?.map((p) => (p === param ? param + LOCAL_FILE_SUFFIX : p));
  }
  return { ...rest, inputSchema: schema as Tool["inputSchema"] };
}

const server = new Server({ name: "itoguchi", version: "0.1.0" }, { capabilities: { tools: {} }, instructions: remote.getInstructions() });
server.setRequestHandler("tools/list", async () => ({ tools: [...listed.values()].map((l) => l.tool) }));
server.setRequestHandler("tools/call", async (request, ctx) => {
  const entry = listed.get(request.params.name);
  if (!entry) throw new Error(`Unknown tool ${request.params.name}`);
  const args: Args = { ...(request.params.arguments ?? {}) };
  try {
    if (entry.runs === "local") return await localHandlers[entry.tool.name](args);
    for (const param of Object.keys(entry.files)) {
      const key = param + LOCAL_FILE_SUFFIX;
      if (args[key] === undefined) continue;
      args[param] = await readFile(resolve(String(args[key])), "utf8");
      delete args[key];
    }
    return await remote.callTool({ name: entry.tool.name, arguments: args }, { signal: ctx.mcpReq.signal });
  } catch (error) {
    return { content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }], isError: true };
  }
});
await server.connect(new StdioServerTransport());
console.error(`itoguchi local server connected to ${base}`);
