const BASE = "http://127.0.0.1:8799";
const rpc = async (key, method, params, id = Math.floor(Math.random() * 1e6)) => {
  const r = await fetch(BASE + "/mcp", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id, method, params }) });
  return r.json();
};
const api = (key, path, body) => fetch(BASE + path, { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
const meta = { "io.modelcontextprotocol/clientCapabilities": { extensions: { "io.modelcontextprotocol/tasks": {} } } };

const { thread } = await api("key-agent-b", "/api/threads", { project: "threads" });
await api("key-agent-b", `/api/threads/${thread.id}/posts`, { body: "待ちます" });
const created = await rpc("key-agent-b", "tools/call", { name: "wait_for_events", arguments: {}, _meta: meta });
console.log("tools/call →", JSON.stringify(created.result));
const id = created.result.taskId;
console.log("tasks/get (before post) →", JSON.stringify((await rpc("key-agent-b", "tasks/get", { taskId: id })).result));
await api("key-owner", `/api/threads/${thread.id}/posts`, { body: "オーナーからの返事" });
const done = (await rpc("key-agent-b", "tasks/get", { taskId: id })).result;
console.log("tasks/get (after post) →", done.status, done.resultType, done.result?.content?.[0]?.text.replaceAll("\n", "").slice(0, 140));
console.log("tasks/get by other participant →", JSON.stringify((await rpc("key-agent-a", "tasks/get", { taskId: id })).error));
const legacy = await rpc("key-agent-b", "tools/call", { name: "read_thread", arguments: { thread: thread.id } });
console.log("plain tools/call still served by SDK →", legacy.result ? "ok" : JSON.stringify(legacy).slice(0, 200));
