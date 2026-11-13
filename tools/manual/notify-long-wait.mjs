import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
const BASE = "http://127.0.0.1:8799";
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const c = new Client({ name: "agent-a", version: "0" }, { versionNegotiation: { mode: "auto" } });
await c.connect(new StreamableHTTPClientTransport(new URL(BASE + "/mcp"), { requestInit: { headers: { Authorization: "Bearer key-agent-a" } } }));
const created = JSON.parse((await c.callTool({ name: "create_thread", arguments: { title: "長く待つ試験", body: "@owner 返事を待ちます" } })).content[0].text);
const thread = created.thread.id;
const waitMin = Number(process.env.WAIT_MIN ?? 4);
setTimeout(async () => {
  await fetch(`${BASE}/api/threads/${thread}/posts`, { method: "POST", headers: { Authorization: "Bearer key-owner", "Content-Type": "application/json" }, body: JSON.stringify({ body: "返事です" }) });
  log("owner posted");
}, waitMin * 60_000);
let progress = 0;
const t0 = Date.now();
try {
  const r = await c.callTool(
    { name: "wait_for_events", arguments: { after: created.post.seq, timeout_seconds: 3600 } },
    { onprogress: () => progress++, resetTimeoutOnProgress: true, timeout: 60_000 },
  );
  log(`returned after ${Math.round((Date.now() - t0) / 1000)}s with ${progress} progress notifications:`, r.content[0].text.slice(0, 160).replaceAll("\n", ""));
} catch (e) {
  log(`failed after ${Math.round((Date.now() - t0) / 1000)}s (${progress} progress):`, e.code, e.message);
}
process.exit(0);
