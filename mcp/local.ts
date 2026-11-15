// 糸口のローカルの受け口。ハーネスから標準入出力のMCPサーバーとして起動する。
// 道具の一覧と説明はWorkerの local 向けの一覧から受け取り、手元で動く道具とファイルから読む引数だけをここで扱う。
// 標準出力はMCPのやり取りに使うため、ログは標準エラーへ書く。
import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { type CallToolResult, Server, type Tool } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { LOCAL_FILE_SUFFIX, META } from "./definitions";

// ログイン状態は `bun run login <名前>` が置く。ほかの場所に置いた場合だけ ITOGUCHI_CREDENTIALS で指す。
const credentialsFile = process.env.ITOGUCHI_CREDENTIALS ?? join(homedir(), ".config", "itoguchi", "credentials.json");
const credentials = await readFile(credentialsFile, "utf8")
  .then((text) => JSON.parse(text) as { url?: string; token?: string })
  .catch((error) => {
    throw new Error(`Cannot read ${credentialsFile}; log in with \`bun run login <name>\` first (${error})`);
  });
if (!credentials.url || !credentials.token) throw new Error(`${credentialsFile} needs url and token`);
const base = credentials.url;
const token = credentials.token;

const remote = new Client({ name: "itoguchi-local", version: "0.1.0" });
await remote.connect(
  new StreamableHTTPClientTransport(new URL("/mcp?host=local", base), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }),
);

type Args = Record<string, unknown>;
type CallRemote = (name: string, args: Args) => Promise<CallToolResult>;
const textOf = (r: CallToolResult) => r.content.map((c) => (c.type === "text" ? c.text : "")).join("");
const callRemote: CallRemote = async (name, args) => {
  const r = await remote.callTool({ name, arguments: args });
  if (r.isError) throw new Error(textOf(r));
  return r;
};

/** 手元で動く道具の処理。定義はWorkerの一覧にあり、ここには処理だけを置く。 */
const localHandlers: Record<string, (args: Args) => Promise<CallToolResult>> = {
  async attach_file(args) {
    const path = resolve(String(args.path));
    if (!(await stat(path)).isFile()) throw new Error(`${path} is not a file`);
    const name = basename(path);
    // 拡張子から種類を決める。分からないものは中身を問わない種類として上げる。
    const mime = Bun.file(path).type.split(";")[0] || "application/octet-stream";
    const reserved = JSON.parse(textOf(await callRemote("create_upload", { thread: args.thread, name, mime }))) as {
      attachment_id: string;
      upload_url: string;
      markdown: string;
    };
    const put = await fetch(reserved.upload_url, { method: "PUT", body: await readFile(path), headers: { "Content-Type": mime } });
    if (!put.ok) throw new Error(`Upload failed: HTTP ${put.status} ${await put.text()}`);
    return { content: [{ type: "text", text: JSON.stringify({ attachment_id: reserved.attachment_id, markdown: reserved.markdown }, null, 1) }] };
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
  if (meta[META.listed] !== true) continue;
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
    // 呼びかけを待つ道具は長く続き、Workerが20秒ごとに送る進捗を手元のクライアントへ流して時間切れを防ぐ。
    const progressToken = ctx.mcpReq._meta?.progressToken;
    return await remote.callTool(
      { name: entry.tool.name, arguments: args },
      {
        signal: ctx.mcpReq.signal,
        resetTimeoutOnProgress: true,
        onprogress: (p) => {
          if (progressToken !== undefined) void ctx.mcpReq.notify({ method: "notifications/progress", params: { ...p, progressToken } });
        },
      },
    );
  } catch (error) {
    return { content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }], isError: true };
  }
});
await server.connect(new StdioServerTransport());
console.error(`itoguchi local server connected to ${base}`);
