import { spawn } from "node:child_process";
import { writeFileSync, appendFileSync } from "node:fs";
const thread = process.argv[2];
const out = new URL("./out/claude-code-events.jsonl", import.meta.url).pathname;
writeFileSync(out, "");
const child = spawn("claude", ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--model", "haiku",
  "--strict-mcp-config", "--mcp-config", new URL("./claude-code-mcp.json", import.meta.url).pathname, "--allowedTools", "mcp__itoguchi"], {
  env: { ...process.env, CLAUDE_AUTO_BACKGROUND_TASKS: "1" }, stdio: ["pipe", "pipe", "pipe"] });
const t0 = Date.now();
const stamp = () => ((Date.now() - t0) / 1000).toFixed(1) + "s";
let buf = "";
child.stdout.on("data", (d) => {
  buf += d; let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    appendFileSync(out, line + "\n");
    try {
      const e = JSON.parse(line);
      const summary = e.type === "assistant" ? e.message.content.map((c) => c.type === "text" ? "text:" + c.text.slice(0, 120) : c.type === "tool_use" ? "tool_use:" + c.name + JSON.stringify(c.input) : c.type).join(" | ")
        : e.type === "user" ? (e.message?.content?.map?.((c) => c.type === "tool_result" ? "tool_result:" + JSON.stringify(c.content).slice(0, 160) : c.type === "text" ? "text:" + c.text.slice(0, 160) : c.type).join(" | ") ?? "")
        : e.type === "result" ? `result:${e.subtype}` : e.type === "system" ? `system:${e.subtype}${e.subtype === "init" ? " mcp=" + JSON.stringify(e.mcp_servers) : ""}` : e.type;
      console.log(stamp(), e.type, summary);
    } catch {}
  }
});
child.stderr.on("data", (d) => process.stderr.write(d));
const send = (text) => child.stdin.write(JSON.stringify({ type: "user", message: { role: "user", content: text } }) + "\n");
send(`MCPサーバー itoguchi のスレッド ${thread} を read_thread で読み、wait_for_events を thread="${thread}" で1回だけ呼んでください。呼んだらこのターンはそれで終えてください。新しい投稿が届いたら、その投稿に post_message で短く返事をしてください。`);
setTimeout(() => { console.log(stamp(), "closing"); child.stdin.end(); setTimeout(() => process.exit(0), 5000); }, Number(process.env.RUN_SEC ?? 150) * 1000);
