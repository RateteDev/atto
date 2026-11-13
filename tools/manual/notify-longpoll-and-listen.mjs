import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
const URL_ = new URL("http://127.0.0.1:8799/mcp");
const log = (...a) => console.log(new Date().toISOString().slice(11, 23), ...a);

async function connect(key, name) {
  const c = new Client({ name, version: "0" }, process.env.MODERN ? { versionNegotiation: { mode: "auto" } } : undefined);
  await c.connect(new StreamableHTTPClientTransport(URL_, { requestInit: { headers: { Authorization: `Bearer ${key}` } } }));
  return c;
}
const post = (key, thread, body) =>
  fetch("http://127.0.0.1:8799/api/post", { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: JSON.stringify({ thread, body }) }).then((r) => r.json());
const parse = (r) => JSON.parse(r.content[0].text);

const a = await connect("key-agent-a", "agent-a");
log("connected; protocol:", a.getNegotiatedProtocolVersion?.() ?? "(n/a)");
const tools = await a.listTools();
log("tools:", tools.tools.map((t) => t.name).join(","));

// 案A：待っている間に別の参加者が投稿する
const base = (await post("key-owner", "t1", "base")).seq;
let t0 = Date.now(), sent;
setTimeout(async () => { sent = Date.now(); await post("key-owner", "t1", "ping for A"); }, 3000);
const got = parse(await a.callTool({ name: "wait_for_events", arguments: { after: base, timeout_seconds: 30 } }));
log(`A: returned after ${Date.now() - t0}ms, ${Date.now() - sent}ms after post`, JSON.stringify(got));

// 案A：誰も投稿しないときは時間切れで空を返す
t0 = Date.now();
const empty = parse(await a.callTool({ name: "wait_for_events", arguments: { after: got.at(-1).seq, timeout_seconds: 5 } }));
log(`A timeout: ${Date.now() - t0}ms`, JSON.stringify(empty));

// 案A：自分の投稿では起きない
t0 = Date.now();
setTimeout(() => a.callTool({ name: "post_message", arguments: { thread: "t1", body: "self" } }), 1000);
const self = parse(await a.callTool({ name: "wait_for_events", arguments: { after: got.at(-1).seq, timeout_seconds: 4 } }));
log(`A self-post ignored: ${Date.now() - t0}ms`, JSON.stringify(self));

// 案B：subscriptions/listen
const events = [];
a.setNotificationHandler("notifications/resources/updated", (n) => { events.push({ t: Date.now(), p: n.params }); });
const sub = await a.listen({ resourceSubscriptions: ["thread://t1", "inbox://all"] });
log("B: honored", JSON.stringify(sub.honoredFilter));
await new Promise((r) => setTimeout(r, 1000));
sent = Date.now();
await post("key-owner", "t1", "ping for B");
await post("key-agent-b", "t2", "other thread");
await new Promise((r) => setTimeout(r, 1500));
log("B: events", JSON.stringify(events.map((e) => ({ ms: e.t - sent, ...e.p }))));
await sub.close();
log("B closed:", await sub.closed);
await a.close();
process.exit(0);
