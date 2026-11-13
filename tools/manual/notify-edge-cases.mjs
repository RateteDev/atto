import { Client, StreamableHTTPClientTransport, DEFAULT_REQUEST_TIMEOUT_MSEC } from "@modelcontextprotocol/client";
const URL_ = new URL("http://127.0.0.1:8799/mcp");
const log = (...a) => console.log(new Date().toISOString().slice(11, 23), ...a);
const connect = async (key, modern) => {
  const c = new Client({ name: key, version: "0" }, modern ? { versionNegotiation: { mode: "auto" } } : undefined);
  await c.connect(new StreamableHTTPClientTransport(URL_, { requestInit: { headers: { Authorization: `Bearer ${key}` } } }));
  return c;
};
const post = (key, thread, body) =>
  fetch("http://127.0.0.1:8799/api/post", { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: JSON.stringify({ thread, body }) }).then((r) => r.json());
log("DEFAULT_REQUEST_TIMEOUT_MSEC =", DEFAULT_REQUEST_TIMEOUT_MSEC);

// 1. 既定の時間切れより長く待たせる
const t1 = (async () => {
  const c = await connect("key-agent-a", true);
  const t0 = Date.now();
  try {
    await c.callTool({ name: "wait_for_events", arguments: { after: 1e9, timeout_seconds: 75 } });
    log(`1: long wait returned after ${Date.now() - t0}ms`);
  } catch (e) {
    log(`1: long wait failed after ${Date.now() - t0}ms:`, e.code ?? "", String(e.message).slice(0, 120));
  }
})();

// 2. 購読を3分黙って開いたままにしてから投稿する
const t2 = (async () => {
  const c = await connect("key-agent-b", true);
  const got = [];
  c.setNotificationHandler("notifications/resources/updated", (n) => got.push(n.params.uri));
  const sub = await c.listen({ resourceSubscriptions: ["inbox://all"] });
  sub.closed.then((r) => log("2: subscription closed:", r));
  await new Promise((r) => setTimeout(r, 180_000));
  await post("key-owner", "t3", "after idle");
  await new Promise((r) => setTimeout(r, 1500));
  log("2: after 3min idle, events:", JSON.stringify(got));
  await sub.close();
})();

// 3. 2025年の版の接続：道具は使えるか、resources/subscribeで通知は届くか
const t3 = (async () => {
  const c = await connect("key-agent-b", false);
  log("3: legacy protocol", c.getNegotiatedProtocolVersion?.());
  const r = await c.callTool({ name: "read_thread", arguments: { thread: "t1", after: 0 } });
  log("3: legacy tool call ok, posts:", JSON.parse(r.content[0].text).length);
  const got = [];
  c.setNotificationHandler("notifications/resources/updated", (n) => got.push(n.params.uri));
  try {
    await c.subscribeResource({ uri: "thread://t1" });
    log("3: legacy subscribe accepted");
  } catch (e) {
    log("3: legacy subscribe failed:", String(e.message).slice(0, 150));
  }
  await post("key-owner", "t1", "legacy check");
  await new Promise((r) => setTimeout(r, 2000));
  log("3: legacy notifications:", JSON.stringify(got));
})();
await Promise.all([t1, t2, t3]);
process.exit(0);
