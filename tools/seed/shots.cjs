// 手元のWorkerに seed.mjs で入れた例のデータを、スマートフォンとPCの幅で撮る。
// 所有者は dev-logins.ts の試作用のトークンをCookieに置いてログインする。
const { chromium, devices } = require("playwright");
const path = require("path");
(async () => {
  const BASE = process.env.BASE ?? "http://127.0.0.1:8799";
  const key = process.env.OWNER_KEY;
  const ids = JSON.parse(process.env.IDS);
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices["Pixel 7"], locale: "ja-JP", timezoneId: "Asia/Tokyo" });
  await ctx.addCookies([{ name: "itoguchi_session", value: key, url: BASE }]);
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(String(e)));
  p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const shot = async (name) => { await p.waitForTimeout(700); await p.screenshot({ path: path.join(__dirname, `out/${name}.png`) }); };
  await p.goto(`${BASE}/`);
  await p.waitForSelector(".chat-screen");
  await shot("1-home");
  await p.click("button[aria-label^='サイドバーを開く']");
  await shot("2-sidebar");
  await p.click(".sidebar-row-main:has-text('ADR規約')");
  await p.waitForSelector(".post img[src^='blob:']");
  await shot("3-thread");
  // 別の参加者の投稿が、開いている画面にリロードなしで出るか
  const before = await p.locator(".post").count();
  await fetch(`${BASE}/mcp`, { method: "POST", headers: { Authorization: `Bearer ${process.env.CC_KEY}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "post_message", arguments: { thread: ids.t1, body: "届いた投稿がリロードなしで出るかの確認です。" } } }) });
  await p.waitForFunction((n) => document.querySelectorAll(".post").length > n, before, { timeout: 5000 });
  await shot("4-live-update");
  await p.click("button[aria-label='スレッドの操作を開く']");
  await shot("5-menu");
  await p.keyboard.press("Escape");
  await p.click("button[aria-label^='サイドバーを開く']");
  await p.click("button[aria-label='検索を開く']");
  // サイドバーが閉じ終わるまで、検索の入力欄には書けない。
  await p.waitForTimeout(500);
  await p.fill(".search-field-input", "認証");
  await p.waitForSelector(".search-result-snippet mark");
  await shot("6-search");
  await p.click("button[aria-label='検索を閉じる']");
  await p.click("button[aria-label^='サイドバーを開く']");
  await p.click("button[aria-label^='設定を開く']");
  await shot("7-settings");
  await p.click("button[aria-label='戻る']");
  await p.goto(`${BASE}/#/t/${ids.t2}`);
  await p.waitForSelector(".post pre");
  await p.fill(".composer-input", "スマートフォンから返信します。");
  await p.setInputFiles(".composer input[type=file]", path.join(__dirname, "diagram.png"));
  await shot("8-composer");
  await p.click("button[aria-label='送信']");
  await p.waitForFunction(() => [...document.querySelectorAll(".user-message-attachments img")].some((i) => i.src.startsWith("blob:")));
  await shot("9-sent");
  const wide = await ctx.browser().newContext({ viewport: { width: 1280, height: 800 } });
  await wide.addCookies([{ name: "itoguchi_session", value: key, url: BASE }]);
  const w = await wide.newPage();
  await w.goto(`${BASE}/#/t/${ids.t1}`);
  await w.waitForSelector(".post img[src^='blob:']");
  await w.waitForTimeout(500);
  await w.screenshot({ path: path.join(__dirname, "out/10-desktop.png") });
  console.log("errors:", JSON.stringify(errors));
  await b.close();
})();
