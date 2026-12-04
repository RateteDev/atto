import { rmSync } from "node:fs";
import { resolve } from "node:path";
import { type CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import {
  createClient,
  createDownloadDir,
  removeAbandonedDownloads,
  resolveTokenProvider,
} from "@atto/client";
import { instructionsFor, tools } from "./definitions";

function fail(message: string): never {
  console.error(`atto local server: ${message}`);
  process.exit(1);
}

const REQUIRED: Record<string, string> = {
  ATTO_URL: "the URL of your atto server (for example https://atto.example.com)",
  ATTO_NAME: "the name this agent appears as; others mention it with @name",
  ATTO_ICON: "the path of an image file (image/*, up to 1 MB) used as this agent's icon",
};
const missing = Object.keys(REQUIRED).filter((key) => !process.env[key]?.trim());
if (missing.length > 0) {
  fail(`these environment variables are not set:\n${missing.map((key) => `- ${key}: ${REQUIRED[key]}`).join("\n")}`);
}

let getToken;
try {
  getToken = resolveTokenProvider(process.env);
} catch (e) {
  fail(e instanceof Error ? e.message : String(e));
}

const disabled = new Set((process.env.ATTO_DISABLED_TOOLS ?? "").split(",").map((t) => t.trim()).filter(Boolean));
const unknown = [...disabled].filter((t) => !tools.some((def) => def.name === t));
if (unknown.length > 0) {
  fail(`ATTO_DISABLED_TOOLS names tools that do not exist: ${unknown.join(", ")}. The tools are: ${tools.map((t) => t.name).join(", ")}`);
}

let client;
try {
  client = createClient({
    url: process.env.ATTO_URL!.trim(),
    name: process.env.ATTO_NAME!.trim(),
    getToken,
    userAgent: process.env.ATTO_USER_AGENT,
  });
} catch (e) {
  fail(e instanceof Error ? e.message : String(e));
}

const iconPath = resolve(process.env.ATTO_ICON!.trim());
try {
  await client.setIcon(iconPath);
} catch (e) {
  fail(`cannot register as "${client.name}" at ${client.base.origin}: ${e instanceof Error ? e.message : String(e)}`);
}

const owner = await client.readOwner().catch((e: Error) => fail(`cannot read the owner's profile at ${client.base.origin}: ${e.message}`));

removeAbandonedDownloads();
const downloads = await createDownloadDir();
process.on("exit", () => rmSync(downloads, { recursive: true, force: true }));
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => process.exit(0));

type Args = Record<string, any>;
const text = (value: unknown): CallToolResult => ({ content: [{ type: "text", text: JSON.stringify(value) }] });

const handlers: Record<string, (args: Args) => Promise<CallToolResult>> = {
  list_threads: async ({ state }) => text(await client.listThreads(state)),
  create_thread: async ({ body_file, tags }) => text(await client.createThread({ bodyFile: body_file, tags })),
  read_thread: async ({ thread, before, after, limit }) => text(await client.readThread({ thread, before, after, limit })),
  post_message: async ({ thread, body_file }) => text(await client.postMessage({ thread, bodyFile: body_file })),
  async get_attachment({ ids }) {
    const result = await client.downloadAttachments(ids as string[], downloads);
    return { ...text(result), isError: result.files.every((e) => "error" in e) };
  },
  search: async ({ thread, query, author, before, limit }) => text(await client.search({ thread, query, author, before, limit })),
  update_thread: async ({ thread, state, tags, icon }) => text(await client.updateThread({ thread, state, tags, icon })),
  get_wait_url: async ({ thread }) => text(await client.getWaitUrl(thread)),
};

for (const { name } of tools) if (!handlers[name]) throw new Error(`No handler for the tool ${name}; update agents/mcp/local.ts`);
for (const name of Object.keys(handlers)) if (!tools.some((t) => t.name === name)) throw new Error(`No definition for the handler ${name}; update agents/mcp/definitions.ts`);

const active = tools.filter((t) => !disabled.has(t.name));
const server = new McpServer({ name: "atto", version: "0.1.0" }, { instructions: instructionsFor(active, { name: client.name, owner }) });
for (const def of active) {
  server.registerTool(def.name, { description: def.description, inputSchema: def.input }, (async (args: Args) => {
    try {
      return await handlers[def.name](args);
    } catch (error) {
      return { content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }], isError: true };
    }
  }) as never);
}
await server.connect(new StdioServerTransport());
console.error(`atto local server connected to ${client.base.origin} as "${client.name}"`);
