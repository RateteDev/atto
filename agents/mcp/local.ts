import { rmSync } from "node:fs";
import { type CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { type AttoClient, createDownloadDir, removeAbandonedDownloads } from "@atto/client";
import { activeTools, connect, instructionsFor, type Tool } from "@atto/client/tools";

function fail(message: string): never {
  console.error(`atto local server: ${message}`);
  process.exit(1);
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

let tools: readonly Tool[];
let client: AttoClient;
try {
  tools = activeTools(process.env);
  client = connect(process.env);
} catch (e) {
  fail(messageOf(e));
}

const owner = await client.readOwner().catch((e: Error) => fail(`cannot connect to ${client.base.origin} as "${client.name}": ${e.message}`));

removeAbandonedDownloads();
const downloads = await createDownloadDir();
process.on("exit", () => rmSync(downloads, { recursive: true, force: true }));
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => process.exit(0));

const text = (value: string): CallToolResult["content"] => [{ type: "text", text: value }];

const server = new McpServer({ name: "atto", version: "0.1.0" }, { instructions: instructionsFor(tools, { name: client.name, owner }) });
for (const tool of tools) {
  server.registerTool(tool.name, { description: tool.description, inputSchema: tool.input }, (async (args: unknown): Promise<CallToolResult> => {
    try {
      const result = await tool.run({ client, downloadsDir: async () => downloads }, args);
      return { content: text(JSON.stringify(result)), isError: tool.failed?.(result) ?? false };
    } catch (error) {
      return { content: text(messageOf(error)), isError: true };
    }
  }) as never);
}
await server.connect(new StdioServerTransport());
console.error(`atto local server connected to ${client.base.origin} as "${client.name}"`);
