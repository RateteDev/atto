// Artifactで画面を試すための、ブラウザの中だけで動く代わりのサーバー。
// 本物のハーネス（Workers）と同じ /api/* の応答と出来事の配信を返し、エージェントの返事は決まった文で真似る。
import { embedMarkdown, markdownToHtml } from "../article/markdown";
import type { ArticleYomilo } from "../article/yomilo";
import { type PreparedBody, prepareBody } from "../article/prepare";
import { type Callable, mentionedIds, sameMentions } from "../../shared/mentions";
import { PAGE_SIZE } from "../../shared/paging";
import { CC_GOALS, CC_R2, CC_TABLES, CODEX_LIMITS, CODEX_SEARCH, OWNER_WAIT } from "./posts";

type Post = { seq: number; thread_id: string; author: string; body: string; created_at: number; prepared: PreparedBody | null };
type Thread = { id: string; state: "open" | "archived"; tags: string[]; title: string | null; icon: string | null; created_by: string; created_at: number; updated_at: number };
type Attachment = { id: string; name: string; mime: string; blob: Blob };
type Frame = { type: "post"; seq: number; thread_id: string; author: string } | { type: "edit"; seq: number; thread_id: string } | { type: "thread"; id: string; state: string } | { type: "read"; thread_id: string } | { type: "participants" };
type Read = { seq: number; thread_id: string; participant: string; read_at: number };
type ApiKey = { id: string; label: string; created_at: number; last_used_at: number; stale: boolean };

const ME = "owner";
let profiles: { id: string; name: string; icon_url: string | null; kind: "owner" | "agent"; time_zone?: string; preferences?: string }[] = [];
export function setProfiles(p: typeof profiles) {
  profiles = p;
}
const AGENTS = ["claude-code", "codex"] as const;
const threads = new Map<string, Thread>();
const posts: Post[] = [];
const attachments = new Map<string, Attachment>();
const reads: Read[] = [];
let keys: ApiKey[] = [];
const sockets = new Set<FakeSocket>();
let idCounter = 0;
const newId = (p: string) => `${p}_${(++idCounter).toString(36)}${Math.random().toString(36).slice(2, 8)}`;

function publish(f: Frame) {
  const data = JSON.stringify(f);
  for (const s of sockets) setTimeout(() => s.onmessage?.({ data } as MessageEvent), 0);
}

let yomilo: ArticleYomilo | undefined;
export function setYomilo(api: ArticleYomilo) {
  yomilo = api;
}

// URLカードの題。デモは外へ取りに行かないので、例の投稿が使うものだけを持つ。
const CARD_TITLES: Record<string, string> = {
  "https://modelcontextprotocol.io/specification/2026-07-28/basic/patterns/subscriptions": "Subscriptions - Model Context Protocol",
  "https://code.claude.com/docs/en/mcp": "Connect Claude Code to tools via MCP - Claude Code Docs",
};

const toBase64 = async (blob: Blob) => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};

// 投稿の描画準備。本物のサーバーと同じ部品（prepareBody）を使い、添付はページの中に埋め込む。
async function prepare(body: string): Promise<PreparedBody | null> {
  if (!yomilo) return null;
  try {
    return await prepareBody(yomilo, body, {
      async media(name) {
        const id = /^attachments\/([\w]+)/.exec(name)?.[1];
        const a = id ? attachments.get(id) : undefined;
        return a ? { kind: "embedded", value: { mediaType: a.mime, bytes: await toBase64(a.blob) } } : undefined;
      },
      async page(href) {
        const title = CARD_TITLES[href];
        return title
          ? { title: { state: "available", value: title }, icon: { state: "missing" } }
          : { title: { state: "failed", value: { message: "デモでは外のページを取得しません" } }, icon: { state: "not-requested" } };
      },
      markdownToHtml,
    });
  } catch (error) {
    console.error("prepare failed", error);
    return null;
  }
}

async function addPost(threadId: string, author: string, body: string, at = Date.now()): Promise<Post> {
  const prepared = await prepare(body);
  const p = { seq: postsOf(threadId).length + 1, thread_id: threadId, author, body, created_at: at, prepared };
  posts.push(p);
  const t = threads.get(threadId)!;
  t.updated_at = at;
  publish({ type: "post", seq: p.seq, thread_id: threadId, author });
  return p;
}

function createThread(by: string, at = Date.now()): Thread {
  const t: Thread = { id: newId("th"), state: "open", tags: [], title: null, icon: null, created_by: by, created_at: at, updated_at: at };
  threads.set(t.id, t);
  return t;
}

/** 投稿を読んだ記録を足す。同じ相手の2度目は数えない。 */
function addRead(p: Post, participant: string, at = Date.now()) {
  if (reads.some((r) => r.thread_id === p.thread_id && r.seq === p.seq && r.participant === participant)) return;
  reads.push({ seq: p.seq, thread_id: p.thread_id, participant, read_at: at });
  publish({ type: "read", thread_id: p.thread_id });
}

const callables = (): Callable[] => profiles.map(({ id, name, kind }) => ({ id, name, kind }));

const postsOf = (threadId: string) => posts.filter((p) => p.thread_id === threadId);

function pageOf(threadId: string, before: string | null, after: string | null) {
  const all = postsOf(threadId);
  const page = after !== null ? all.filter((p) => p.seq > Number(after)).slice(0, PAGE_SIZE) : all.filter((p) => before === null || p.seq < Number(before)).slice(-PAGE_SIZE);
  const first = page[0]?.seq ?? (after !== null ? Number(after) + 1 : Number(before ?? 1));
  const last = page.at(-1)?.seq ?? (after !== null ? Number(after) : Number(before ?? 1) - 1);
  return { posts: page, has_older: all.some((p) => p.seq < first), has_newer: all.some((p) => p.seq > last) };
}

const firstBody = (threadId: string) => posts.find((p) => p.thread_id === threadId)?.body.slice(0, 300) ?? null;

function summaries(state: string) {
  return [...threads.values()]
    .filter((t) => state === "all" || t.state === state)
    .sort((a, b) => b.updated_at - a.updated_at)
    .map((t) => {
      const ps = posts.filter((p) => p.thread_id === t.id);
      const last = ps.at(-1);
      return { ...t, first_body: firstBody(t.id), last_seq: last?.seq ?? null, last_at: last?.created_at ?? null, last_author: last?.author ?? null, last_body: last?.body.slice(0, 1000) ?? null, post_count: ps.length, authors: [...new Set(ps.map((p) => p.author))] };
    });
}

// ---- エージェントの返事の真似 ----
// 所有者の投稿のあと、呼ばれたエージェント（@名前）か、そのスレッドで最後に話したエージェントが返す。
function scheduleAgentReply(threadId: string, body: string) {
  const t = threads.get(threadId);
  if (!t || t.state === "archived") return;
  const called = mentionedIds(body, callables());
  const mentioned = AGENTS.filter((a) => called.includes(a));
  const lastAgent = [...posts].reverse().find((p) => p.thread_id === threadId && p.author !== ME)?.author;
  const who = mentioned.length > 0 ? mentioned : [lastAgent ?? "claude-code"];
  const asked = [...posts].reverse().find((p) => p.thread_id === threadId && p.author === ME);
  who.forEach((agent, i) => {
    // 返事を書くエージェントは、その前に呼ばれた投稿を読む。読まれた投稿は直せなくなる。
    setTimeout(() => {
      if (asked) addRead(asked, agent);
      void addPost(threadId, agent, replyText(agent, body));
    }, 1600 + i * 1400 + Math.random() * 600);
  });
}

function replyText(agent: string, body: string) {
  const images = (body.match(/^::image\{/gm) ?? []).length;
  const files = (body.match(/\]\(attachments\//g) ?? []).length;
  const text = body.replace(/^::[\w-]+\{.*\}[ \t]*$/gm, "").replace(/\[[^\]]*\]\(attachments\/[^)]+\)/g, "").replace(/@[\w-]+/g, "").trim();
  const quote = text ? `> ${text.split("\n")[0].slice(0, 60)}${text.length > 60 ? "…" : ""}\n\n` : "";
  const lines: string[] = [];
  if (images > 0) lines.push(`画像を${images}枚受け取りました。`);
  if (files > 0) lines.push(`ファイルを${files}件受け取りました。`);
  lines.push(agent === "codex" ? "確認しました。\n手元で試してから結果を書きます。" : "読みました。\n進め方を整理して、このスレッドに返します。");
  return `@owner\n\n${quote}${lines.join("\n")}`;
}

// ---- /api/* の応答 ----
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });

async function handle(url: URL, init: RequestInit): Promise<Response> {
  const parts = url.pathname.split("/").filter(Boolean).slice(1);
  const m = (init.method ?? "GET").toUpperCase();
  const body = async () => JSON.parse(String(init.body ?? "{}"));
  if (parts[0] === "me" && parts.length === 1) {
    const me = profiles.find((p) => p.id === ME);
    if (m === "PATCH") {
      const { name, time_zone, preferences } = await body();
      if (me && name !== undefined) me.name = name;
      if (me && time_zone !== undefined) me.time_zone = time_zone;
      if (me && preferences !== undefined) me.preferences = preferences;
      publish({ type: "participants" });
      return json({ ok: true });
    }
    return json({ ...me, id: ME, name: me?.name ?? ME });
  }
  if (parts[0] === "me" && parts[1] === "icon") return json({ changed: false });
  if (parts[0] === "participants") return json(profiles);
  if (parts[0] === "keys") {
    if (m === "GET") return json(keys);
    if (m === "DELETE") keys = keys.filter((k) => k.id !== parts[1]);
    else {
      const { label } = await body();
      keys.push({ id: newId("key"), label, created_at: Date.now(), last_used_at: Date.now(), stale: false });
    }
    return json({ ok: true, token: "itg_demo_0000000000000000" });
  }
  if (parts[0] === "search") {
    const q = (url.searchParams.get("q") ?? "").trim();
    if (!q) return json([]);
    // 本番と同じく、スレッドごとに一番新しく当たった投稿だけを返す。
    const latest = new Map(posts.filter((p) => p.body.includes(q)).map((p) => [p.thread_id, p]));
    return json([...latest.values()].sort((a, b) => b.created_at - a.created_at));
  }
  if (parts[0] === "threads" && parts.length === 1) {
    if (m === "GET") return json(summaries(url.searchParams.get("state") ?? "open"));
    const { body: b } = await body();
    if (!b?.trim()) return json({ error: "body is required" }, 400);
    const thread = createThread(ME);
    const post = await addPost(thread.id, ME, b);
    scheduleAgentReply(thread.id, b);
    return json({ thread, post });
  }
  if (parts[0] === "threads" && parts[1]) {
    const t = threads.get(parts[1]);
    if (!t) return json({ error: "no such thread" }, 404);
    if (parts.length === 2 && m === "PATCH") {
      const { title, icon } = await body();
      if (title !== undefined) t.title = title?.trim() || null;
      if (icon !== undefined) t.icon = icon;
      publish({ type: "thread", id: t.id, state: t.state });
      return json(t);
    }
    if (parts.length === 2 && m === "DELETE") {
      threads.delete(t.id);
      posts.splice(0, posts.length, ...posts.filter((x) => x.thread_id !== t.id));
      reads.splice(0, reads.length, ...reads.filter((r) => r.thread_id !== t.id));
      publish({ type: "deleted", id: t.id });
      return json({ ok: true });
    }
    if (parts.length === 2) return json({ thread: t, ...pageOf(t.id, url.searchParams.get("before"), url.searchParams.get("after")) });
    if (parts[2] === "reads") return json(reads.filter((r) => r.thread_id === t.id && r.seq >= Number(url.searchParams.get("from") ?? 1)));
    // 投稿の取得と編集。本物のサーバーと同じ条件・順序・状態の番号で断る。
    if (parts[2] === "posts" && parts[3] && m === "GET") {
      const p = posts.find((x) => x.thread_id === t.id && x.seq === Number(parts[3]));
      return p ? json(p) : json({ error: "no such post" }, 404);
    }
    if (parts[2] === "posts" && parts[3] && m === "PATCH") {
      const { body: next } = await body();
      if (typeof next !== "string" || !next.trim()) return json({ error: "body is required" }, 400);
      const p = posts.find((x) => x.thread_id === t.id && x.seq === Number(parts[3]));
      if (!p) return json({ error: "no such post" }, 404);
      if (p.author !== ME) return json({ error: "only the owner's own posts can be edited" }, 403);
      const read = reads.some((r) => r.thread_id === p.thread_id && r.seq === p.seq);
      if (!sameMentions(p.body, next, callables())) return read ? json({ error: "the post has been read and can no longer be edited" }, 409) : json({ error: "the people mentioned cannot be changed" }, 422);
      if (read) return json({ error: "the post has been read and can no longer be edited" }, 409);
      if (t.state === "archived") return json({ error: "the thread is archived" }, 409);
      p.body = next;
      publish({ type: "edit", seq: p.seq, thread_id: t.id });
      return json(p);
    }
    if (parts[2] === "posts") {
      const { body: b } = await body();
      if (!b?.trim()) return json({ error: "body is required" }, 400);
      const p = await addPost(t.id, ME, b);
      scheduleAgentReply(t.id, b);
      return json(p);
    }
    if (parts[2] === "state") {
      const { state } = await body();
      t.state = state;
      t.updated_at = Date.now();
      publish({ type: "thread", id: t.id, state });
      return json({ ok: true });
    }
  }
  if (parts[0] === "attachments" && parts.length === 1 && m === "POST") {
    const name = url.searchParams.get("name") ?? "file";
    const mime = new Headers(init.headers).get("Content-Type") ?? "application/octet-stream";
    const a = { id: newId("at"), name, mime, blob: init.body as Blob };
    attachments.set(a.id, a);
    return json({ id: a.id, name, mime });
  }
  if (parts[0] === "attachments" && parts[1]) {
    const a = attachments.get(parts[1]);
    return a ? new Response(a.blob, { headers: { "Content-Type": a.mime } }) : json({ error: "no such attachment" }, 404);
  }
  return json({ error: "not found" }, 404);
}

// ---- fetchとWebSocketの差し替え ----
class FakeSocket {
  readyState = 1;
  onmessage: ((e: MessageEvent) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor() {
    sockets.add(this);
  }
  send(data: string) {
    if (data === "ping") setTimeout(() => this.onmessage?.({ data: "pong" } as MessageEvent), 0);
  }
  close() {
    sockets.delete(this);
  }
}

export function install() {
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    // 枠によっては location が about: になるので、相対のパスは決まった基準で読む。
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, raw.startsWith("/") ? "https://threads.demo" : location.href);
    if (!url.pathname.startsWith("/api/")) return realFetch(input, init);
    await new Promise((r) => setTimeout(r, 60));
    return handle(url, init);
  };
  (window as unknown as { WebSocket: unknown }).WebSocket = FakeSocket;
}

// ---- 例のデータ ----
export async function seed(diagramPng: string) {
  const min = 60_000;
  const t0 = Date.now() - 95 * min;
  const bin = atob(diagramPng);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);

  const t1 = createThread(ME, t0);
  const diagram = { id: newId("at"), name: "notify.png", mime: "image/png", blob: new Blob([bytes], { type: "image/png" }) };
  attachments.set(diagram.id, diagram);
  await addPost(t1.id, ME, "ADR規約をなくしたいです。\nレビューが重く、真意はやり取りの原文にいちばん残ると考えています。\n@Claude Code 目的を分解してください。", t0);
  await addPost(t1.id, "claude-code", CC_GOALS(`attachments/${diagram.id}/notify.png`), t0 + 4 * min);
  await addPost(t1.id, ME, OWNER_WAIT, t0 + 20 * min);
  await addPost(t1.id, "codex", CODEX_LIMITS, t0 + 26 * min);

  const t2 = createThread("claude-code", t0 + 40 * min);
  await addPost(t2.id, "claude-code", CC_R2, t0 + 40 * min);
  await addPost(t2.id, ME, "問題ありません。\n失敗を隠さない方針で進めてください。", t0 + 52 * min);
  await addPost(t2.id, "claude-code", "了解です。\n実装して手元の検査を通しました。", t0 + 70 * min);

  const t3 = createThread(ME, t0 - 1440 * min);
  await addPost(t3.id, ME, "「認証」で検索しても出てきません。", t0 - 1440 * min);
  await addPost(t3.id, "codex", CODEX_SEARCH, t0 - 1420 * min);
  await addPost(t3.id, ME, "見つかるようになりました。\nありがとう。", t0 - 1400 * min);
  t3.state = "archived";

  // 投稿の見た目を確かめるスレッド。読まれた投稿・まだ読まれていない投稿・列の数が違う表を並べ、いちばん新しいスレッドにする。
  const t4 = createThread(ME, t0 + 72 * min);
  const shot = { id: newId("at"), name: "notify.png", mime: "image/png", blob: new Blob([bytes], { type: "image/png" }) };
  attachments.set(shot.id, shot);
  const asked = await addPost(t4.id, ME, "とてもいい感じですね。\n常にテキストよりもほかの表現でより分かりやすく伝えられないかを考えながら返信してみて。\n\n@Claude Code 権限としてはどう？\n私のGitHubには自由に触れる？", t0 + 72 * min);
  addRead(asked, "claude-code", t0 + 73 * min);
  addRead(asked, "codex", t0 + 75 * min);
  const answered = await addPost(t4.id, "claude-code", CC_TABLES, t0 + 78 * min);
  addRead(answered, "codex", t0 + 79 * min);
  await addPost(t4.id, ME, `いいね。とても見やすいよ。\nただゲームテーマだと背景の主張が強くて少し見づらいかな。\n@Codex エージェントの発言の部分には背景をつけるべきかな？\n\n${embedMarkdown(shot.id, shot.name, shot.mime)}`, t0 + 90 * min);

  const day = 1440 * min;
  const now = Date.now();
  keys = [
    { id: "key_cc", label: "ノートPC", created_at: now - 40 * day, last_used_at: now - 5 * min, stale: false },
    { id: "key_codex", label: "デスクトップ", created_at: now - 38 * day, last_used_at: now - day, stale: false },
    { id: "key_ci", label: "古いノートPC", created_at: now - 50 * day, last_used_at: now - 41 * day, stale: true },
  ];
}
