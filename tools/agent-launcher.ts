// 所有者が投稿したスレッドに、そのリポジトリを作業場所にしたClaude Codeを起こす手元の常駐役。
// 起こした後の返事と待ちはClaude自身がMCP（post_message・wait_for_events）で行い、ここは起動・停止と見張りだけを持つ。
import { type ChildProcess, spawn } from "node:child_process";
import { appendFileSync, chmodSync, existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { reposRoot, syncProjects } from "./projects";

const key = process.env.THREADS_KEY;
if (!key) throw new Error("THREADS_KEY is required (the agent's API key from .dev.vars)");
const base = process.env.BASE ?? "http://127.0.0.1:8799";
const IDLE_MS = 6 * 60 * 60 * 1000;
// Claudeが待ちを置かずにターンを終えたとき、投稿に気づかないままになるので、この時間だけ様子を見てから起こす。
const NUDGE_AFTER_MS = 15_000;

type Profile = { name: string; kind: "human" | "agent" };
type ThreadSummary = { id: string; project: string | null; state: "open" | "closed"; last_author: string | null };
type Frame = { type: "post"; seq: number; thread_id: string; author: string } | { type: "thread"; id: string; state: string };
type Agent = { child: ChildProcess; busy: boolean; turns: number; lastActivity: number; stopping: boolean; log: string };

const call = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
  const res = await fetch(base + path, { ...init, headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return res.json() as Promise<T>;
};
const say = (thread: string, body: string) => call(`/api/threads/${thread}/posts`, { method: "POST", body: JSON.stringify({ body }) });
const log = (thread: string, msg: string) => console.log(`${new Date().toISOString()} [${thread}] ${msg}`);

const humans = new Set((await call<Profile[]>("/api/participants")).filter((p) => p.kind === "human").map((p) => p.name));
const workDir = mkdtempSync(join(tmpdir(), "threads-launcher-"));
const mcpConfig = join(workDir, "mcp.json");
writeFileSync(mcpConfig, JSON.stringify({ mcpServers: { threads: { type: "http", url: `${base}/mcp`, headers: { Authorization: `Bearer ${key}` } } } }));
chmodSync(mcpConfig, 0o600);

const agents = new Map<string, Agent>();

const standing = (thread: string, project: string) =>
  [
    `あなたはスレッドの場（MCPサーバー threads）で、スレッド ${thread} を受け持つエージェントです。作業場所はリポジトリ ${project} です。`,
    "所有者はこのスレッドだけを見ています。返事は必ず post_message でこのスレッドに書き、このセッションの最終出力には書かないでください。",
    `返事を書き終えたら、wait_for_events を thread="${thread}" と最後に見た cursor（after）で呼んで、ターンを終えてください。新しい投稿で起こされたら、読んで返事をし、また待ってください。`,
  ].join("\n");

function send(a: Agent, text: string) {
  a.busy = true;
  a.turns++;
  a.child.stdin?.write(`${JSON.stringify({ type: "user", message: { role: "user", content: text } })}\n`);
}

function launch(thread: string, project: string) {
  const cwd = join(reposRoot, project);
  if (project.includes("/") || project.startsWith(".") || !existsSync(cwd)) {
    log(thread, `no repository at ${cwd}`);
    void say(thread, `リポジトリ ${project} が手元に見つからないため、エージェントを起こせませんでした。`);
    return;
  }
  const child = spawn(
    "claude",
    ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--permission-mode", "auto", "--mcp-config", mcpConfig, "--append-system-prompt", standing(thread, project)],
    { cwd, env: { ...process.env, CLAUDE_AUTO_BACKGROUND_TASKS: "1" }, stdio: ["pipe", "pipe", "pipe"] },
  );
  const a: Agent = { child, busy: false, turns: 0, lastActivity: Date.now(), stopping: false, log: join(workDir, `${thread}.jsonl`) };
  agents.set(thread, a);
  log(thread, `started claude in ${cwd} (pid ${child.pid}, log ${a.log})`);

  let buf = "";
  child.stdout?.on("data", (d) => {
    buf += d;
    for (let i = buf.indexOf("\n"); i >= 0; i = buf.indexOf("\n")) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      appendFileSync(a.log, `${line}\n`);
      let e: { type?: string; subtype?: string; message?: { content?: { type: string; name?: string }[] } };
      try {
        e = JSON.parse(line);
      } catch {
        continue;
      }
      // MCP Tasksの待ちが終わってClaudeが起きると、新しいターンの init が来る。
      if (e.type === "system" && e.subtype === "init" && !a.busy) {
        a.busy = true;
        a.turns++;
      }
      if (e.type === "result") {
        a.busy = false;
        log(thread, `turn ended (${e.subtype})`);
      }
      if (e.type === "assistant") for (const c of e.message?.content ?? []) if (c.type === "tool_use") log(thread, `tool ${c.name}`);
    }
  });
  child.stderr?.on("data", (d) => appendFileSync(a.log, `# stderr ${d}`));
  child.on("exit", (code) => {
    agents.delete(thread);
    log(thread, `claude exited (${code})`);
    if (!a.stopping && code !== 0) void say(thread, `エージェントが異常終了しました（終了コード ${code}）。次の投稿で起こし直します。`);
  });
  send(a, `スレッド ${thread} を read_thread で最初から読み、所有者の最新の投稿に返事をしてください。`);
}

function stop(thread: string, why: string) {
  const a = agents.get(thread);
  if (!a) return;
  log(thread, `stopping: ${why}`);
  a.stopping = true;
  a.child.stdin?.end();
  setTimeout(() => a.child.kill(), 10_000).unref();
}

async function onHumanPost(thread: string) {
  const a = agents.get(thread);
  if (!a) {
    const { thread: t } = await call<{ thread: ThreadSummary }>(`/api/threads/${thread}?after=${Number.MAX_SAFE_INTEGER}`);
    if (t.state !== "open") return;
    if (!t.project) return log(thread, "thread has no project; skipped");
    return launch(thread, t.project);
  }
  a.lastActivity = Date.now();
  const turns = a.turns;
  setTimeout(() => {
    if (agents.get(thread) !== a || a.busy || a.turns !== turns) return;
    log(thread, "agent did not wake for a new post; nudging");
    send(a, "新しい投稿があります。read_thread で読んで返事をし、wait_for_events で待ってください。");
  }, NUDGE_AFTER_MS);
}

function connect(delay = 1000) {
  const ws = new WebSocket(`${base.replace(/^http/, "ws")}/api/feed?key=${encodeURIComponent(key!)}`);
  const ping = setInterval(() => ws.readyState === WebSocket.OPEN && ws.send("ping"), 30_000);
  ws.onopen = () => {
    delay = 1000;
    console.log(`${new Date().toISOString()} feed connected`);
  };
  ws.onmessage = (e) => {
    if (e.data === "pong") return;
    const f = JSON.parse(String(e.data)) as Frame;
    if (f.type === "post") {
      const a = agents.get(f.thread_id);
      if (a) a.lastActivity = Date.now();
      if (humans.has(f.author)) onHumanPost(f.thread_id).catch((err) => log(f.thread_id, String(err)));
    }
    if (f.type === "thread" && f.state === "closed") stop(f.id, "thread closed");
  };
  ws.onclose = () => {
    clearInterval(ping);
    setTimeout(() => connect(Math.min(delay * 2, 30_000)), delay);
  };
}

const names = await syncProjects(base, key);
console.log(`registered ${names.length} projects; logs in ${workDir}`);
connect();

// 起動していない間に所有者が書いて返事を待っているスレッドを拾う。
for (const t of await call<ThreadSummary[]>("/api/threads?state=open")) {
  if (t.last_author && humans.has(t.last_author) && t.project) launch(t.id, t.project);
}

setInterval(() => {
  for (const [thread, a] of agents) if (Date.now() - a.lastActivity > IDLE_MS) stop(thread, "idle");
}, 60_000);

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    for (const thread of agents.keys()) stop(thread, sig);
    setTimeout(() => process.exit(0), 2_000);
  });
}
