import DOMPurify from "dompurify";
import { Marked } from "marked";
import { type PreparedBody } from "./article/prepare";
import { renderMarkdownBody, renderPreparedBody } from "./article/body";
import { createFigureViewer } from "./components/FigureViewer";
import "./styles/meply-tokens.css";
import "./styles/global.css";
import "./styles/app.css";
import "./styles/list.css";
import "./styles/thread.css";
import "./styles/composer.css";

type Post = { seq: number; thread_id: string; author: string; body: string; created_at: number; prepared?: PreparedBody | null };
type ThreadSummary = { id: string; project: string | null; state: "open" | "closed"; updated_at: number; first_body: string | null; last_author: string | null; last_body: string | null; post_count: number };
type Thread = { id: string; project: string | null; state: "open" | "closed" };
type Hit = Post & { first_body: string | null };

// ---- 鍵と通信 ----
const KEY_NAME = "threads-api-key";
const storage = {
  get: () => { try { return localStorage.getItem(KEY_NAME); } catch { return null; } },
  set: (v: string) => { try { localStorage.setItem(KEY_NAME, v); } catch {} },
  clear: () => { try { localStorage.removeItem(KEY_NAME); } catch {} },
};
const hooks = window as unknown as { __THREADS_KEY__?: string; __THREADS_MEMORY_ROUTER__?: boolean };
let apiKey = hooks.__THREADS_KEY__ ?? storage.get();
let me = "";

// 画面の遷移。普段はURLの#で、Artifactのように#を使えない場所ではメモリ上で持つ。
const memoryRouter = Boolean(hooks.__THREADS_MEMORY_ROUTER__);
let memoryPath = "#/";
const here = () => (memoryRouter ? memoryPath : location.hash);
function go(path: string, { replace = false } = {}) {
  if (memoryRouter) {
    memoryPath = path;
    route();
  } else if (replace) {
    history.replaceState(null, "", location.pathname + path);
    route();
  } else location.hash = path;
}

const fromHash = memoryRouter ? null : location.hash.match(/key=([^&]+)/);
if (fromHash) {
  apiKey = decodeURIComponent(fromHash[1]);
  storage.set(apiKey);
  history.replaceState(null, "", location.pathname + "#/");
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, { ...init, headers: { Authorization: `Bearer ${apiKey}`, ...(init.headers ?? {}) } });
  if (res.status === 401) {
    storage.clear();
    apiKey = null;
    route();
    throw new Error("unauthorized");
  }
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return res.json() as Promise<T>;
}
const postJson = <T>(path: string, body: unknown) => call<T>(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

// ---- 出来事の受信 ----
type Frame = { type: "post"; seq: number; thread_id: string; author: string } | { type: "thread"; id: string; state: string };
const listeners = new Set<(f: Frame) => void>();
let socket: WebSocket | undefined;
function connectFeed(delay = 1000) {
  if (!apiKey || socket) return;
  const ws = new WebSocket(`${location.origin.replace(/^http/, "ws")}/api/feed?key=${encodeURIComponent(apiKey)}`);
  socket = ws;
  const ping = setInterval(() => ws.readyState === 1 && ws.send("ping"), 30_000);
  ws.onmessage = (e) => {
    if (e.data === "pong") return;
    const f = JSON.parse(e.data) as Frame;
    for (const l of listeners) l(f);
  };
  ws.onclose = () => {
    clearInterval(ping);
    socket = undefined;
    setTimeout(() => connectFeed(Math.min(delay * 2, 30_000)), delay);
  };
}

// ---- 参加者 ----
// 名前（@で呼ぶ識別子）とは別に、表示名とアイコンを持つ。設定のない参加者は名前と頭文字で出す。
type Profile = { name: string; display_name: string; avatar: string | null; kind: "human" | "agent" };
let profiles = new Map<string, Profile>();
const profileOf = (name: string): Profile => profiles.get(name) ?? { name, display_name: name, avatar: null, kind: "agent" };
const displayName = (name: string) => profileOf(name).display_name;
function avatar(name: string) {
  const p = profileOf(name);
  const el = document.createElement("span");
  el.className = "avatar";
  el.dataset.kind = p.kind;
  el.setAttribute("aria-hidden", "true");
  if (p.avatar) {
    const img = document.createElement("img");
    img.src = p.avatar;
    img.alt = "";
    el.append(img);
  } else el.textContent = [...p.display_name][0]?.toUpperCase() ?? "?";
  return el;
}

// ---- 部品 ----
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string | boolean | undefined> = {}, ...children: (Node | string | null | undefined)[]) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k === "class") el.className = String(v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children) if (c !== null && c !== undefined) el.append(c);
  return el;
}

const ICONS = {
  back: '<path d="M15 5l-7 7 7 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  send: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  file: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/>',
};
function icon(name: keyof typeof ICONS) {
  const span = document.createElement("span");
  span.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
  return span.firstElementChild as SVGElement;
}
function iconButton(name: keyof typeof ICONS, label: string, onClick: () => void, cls = "icon-button") {
  const b = h("button", { class: cls, type: "button", "aria-label": label, title: label });
  b.append(icon(name));
  b.addEventListener("click", onClick);
  return b;
}

function formatTime(ms: number) {
  const d = new Date(ms);
  const now = new Date();
  const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (d.toDateString() === now.toDateString()) return hm;
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `昨日 ${hm}`;
  return d.getFullYear() === now.getFullYear() ? `${d.getMonth() + 1}/${d.getDate()} ${hm}` : `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

// 添付は本文から attachments/<ID>/<名前> の相対パスで参照する。画像は鍵付きで読み、ページ内のURLに替える。
const ATTACHMENT = /^(?:attachments\/([\w]+)(?:\/[^?#]*)?|attachment:([\w]+))$/;
const attachmentId = (ref: string | null) => {
  const m = ref ? ATTACHMENT.exec(ref) : null;
  return m ? (m[1] ?? m[2]) : null;
};
const blobUrls = new Map<string, Promise<string>>();
function attachmentUrl(id: string) {
  let p = blobUrls.get(id);
  if (!p) {
    p = fetch(`/api/attachments/${id}`, { headers: { Authorization: `Bearer ${apiKey}` } }).then(async (r) => URL.createObjectURL(await r.blob()));
    blobUrls.set(id, p);
  }
  return p;
}

let viewer: ReturnType<typeof createFigureViewer> | undefined;
function zoom(target: Parameters<ReturnType<typeof createFigureViewer>["open"]>[0]) {
  if (!viewer) {
    viewer = createFigureViewer(() => {});
    document.body.append(viewer.element);
  }
  viewer.open(target);
}

// 人の投稿はMeplyの発言と同じく、改行をそのまま残した吹き出しにし、添付は吹き出しの上に並べる。
const EMBED_LINE = /^(?:::(image|video)\{src="(attachments\/[^"]+)"[^}]*\}|\[([^\]]*)\]\((attachments\/[^)\s]+)\))[ \t]*$/;
function renderHumanBody(post: Post) {
  const items: HTMLElement[] = [];
  const text: string[] = [];
  for (const line of post.body.split("\n")) {
    const m = EMBED_LINE.exec(line.trim());
    const id = m ? attachmentId(m[2] ?? m[4]) : null;
    if (!m || !id) {
      text.push(line);
      continue;
    }
    if (m[1] === "image") {
      const img = h("img", { alt: "" }) as HTMLImageElement;
      attachmentUrl(id).then((u) => (img.src = u));
      const button = h("button", { class: "post-attachment", type: "button", "aria-label": "画像を拡大" }, img);
      button.addEventListener("click", () => img.src && zoom({ kind: "image", source: img.src, alt: "" }));
      items.push(h("li", {}, button));
    } else if (m[1] === "video") {
      const video = h("video", { controls: true, preload: "metadata" }) as HTMLVideoElement;
      attachmentUrl(id).then((u) => (video.src = u));
      items.push(h("li", { class: "post-attachment" }, video));
    } else {
      const chip = h("button", { class: "file-link", type: "button" }, icon("file"), decodeURIComponent(m[3] || "ファイル"));
      chip.addEventListener("click", async () => window.open(await attachmentUrl(id), "_blank"));
      items.push(h("li", {}, chip));
    }
  }
  const body = text.join("\n").trim();
  return h(
    "div",
    { class: "human-body" },
    items.length > 0 ? h("ul", { class: "post-attachments" }, ...items) : null,
    body ? h("div", { class: "post-body human-bubble" }, body) : null,
  );
}

// エージェントの本文。描画準備があればyomiloの描画で、無ければ通常のMarkdownで描く。
const marked = new Marked({ gfm: true, breaks: true });
function renderBody(post: Post) {
  const asMarkdown = () =>
    renderMarkdownBody(DOMPurify.sanitize(marked.parse(post.body) as string, { ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|attachments\/|attachment:|#)/i }));
  let div: HTMLElement;
  try {
    div = post.prepared ? renderPreparedBody(post.prepared, zoom) : asMarkdown();
  } catch (error) {
    // 描画部が受け付けない本文（固定色のSVGなど）は、投稿ごと消さずに通常のMarkdownで出す。
    console.warn("article render failed", error);
    div = asMarkdown();
  }
  div.classList.add("post-body");
  for (const el of div.querySelectorAll<HTMLImageElement | HTMLVideoElement | HTMLSourceElement>("img[src], video[src], source[src]")) {
    const id = attachmentId(el.getAttribute("src"));
    if (!id) continue;
    el.removeAttribute("src");
    attachmentUrl(id).then((u) => (el.src = u));
  }
  for (const a of div.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    const id = attachmentId(a.getAttribute("href"));
    if (id) {
      a.classList.add("file-link");
      a.prepend(icon("file"));
      a.removeAttribute("href");
      a.tabIndex = 0;
      a.addEventListener("click", async () => window.open(await attachmentUrl(id), "_blank"));
    } else if (/^https?:/.test(a.getAttribute("href") ?? "")) {
      a.target = "_blank";
      a.rel = "noopener noreferrer";
    }
  }
  return div;
}

// 一覧の抜粋。Markdownの記号を出さず、画像は[画像]、表は値だけにする。
function plainText(md: string) {
  md = md
    .replace(/^::image\{.*\}[ \t]*$/gm, "[画像]")
    .replace(/^::video\{.*\}[ \t]*$/gm, "[動画]")
    .replace(/^::(url|tweet)-card\{.*\}[ \t]*$/gm, "[リンク]")
    .replace(/^:::svg\{[^\n]*\n[\s\S]*?^:::[ \t]*$/gm, "[図]")
    .replace(/^:::[\w-]*(\{.*\})?[ \t]*$/gm, "")
    .replace(/^(#{1,6}) [>v] /gm, "$1 ");
  // 画面の外の文書で組み立てるので、画像の読み込みは始まらない。
  const div = new DOMParser().parseFromString(DOMPurify.sanitize(marked.parse(md) as string), "text/html").body;
  for (const img of div.querySelectorAll("img")) img.replaceWith(" [画像] ");
  for (const cell of div.querySelectorAll("th, td, li, p, pre, tr")) cell.append(" ");
  return (div.textContent ?? "").replace(/\s+/g, " ").trim();
}

// スレッドは題を持たないので、最初の投稿の最初の行を題として見せる。
function titleOf(firstBody: string | null) {
  const line = firstBody?.split("\n").map((l) => l.trim()).find((l) => l && !/^:{2,3}/.test(l));
  return (line && plainText(line)) || "（まだ投稿がありません）";
}

// ---- 画面 ----
const root = document.getElementById("app")!;
let cleanup: (() => void) | undefined;
function mount(screen: HTMLElement, dispose?: () => void) {
  cleanup?.();
  cleanup = dispose;
  root.replaceChildren(screen);
}

function loginScreen() {
  const input = h("input", { type: "password", autocomplete: "current-password", id: "key" }) as HTMLInputElement;
  const submit = h("button", { class: "text-button", "data-tone": "primary", type: "submit" }, "入る");
  const form = h("form", { class: "new-thread" }, h("label", { class: "field", for: "key" }, "APIキー", input), submit);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    apiKey = input.value.trim();
    storage.set(apiKey);
    route();
  });
  mount(h("div", { class: "screen" }, h("header", { class: "bar", "data-root": "true" }, h("h1", { class: "bar-title" }, "スレッド")), form, h("div")));
  input.focus();
}

let listState: "open" | "closed" = "open";
let listQuery = "";
function listScreen() {
  const list = h("ul", { class: "thread-list" });
  const empty = h("p", { class: "empty", hidden: true });
  const search = h("input", { id: "search", type: "search", placeholder: "投稿を検索", value: listQuery, "aria-label": "投稿を検索" }) as HTMLInputElement;
  const segOpen = h("button", { type: "button", "aria-pressed": String(listState === "open") }, "開いている");
  const segClosed = h("button", { type: "button", "aria-pressed": String(listState === "closed") }, "閉じた");
  const segments = h("div", { class: "segments", role: "group", "aria-label": "スレッドの状態" }, segOpen, segClosed);

  const showThreads = async () => {
    const threads = await call<ThreadSummary[]>(`/api/threads?state=${listState}`);
    list.replaceChildren(
      ...threads.map((t) => {
        const b = h(
          "button",
          { class: "thread-item", type: "button" },
          h("span", { class: "thread-title" }, titleOf(t.first_body)),
          h("span", { class: "thread-time" }, formatTime(t.updated_at)),
          t.last_body ? h("span", { class: "thread-last" }, `${displayName(t.last_author ?? "")}: ${plainText(t.last_body)}`) : null,
          h("span", { class: "thread-meta" }, t.project ? h("span", { class: "chip" }, t.project) : null, h("span", {}, `${t.post_count}件`)),
        );
        b.addEventListener("click", () => (go(`#/t/${t.id}`)));
        return h("li", {}, b);
      }),
    );
    empty.textContent = listState === "open" ? "開いているスレッドはありません" : "閉じたスレッドはありません";
    empty.hidden = threads.length > 0;
  };

  const showHits = async (q: string) => {
    const hits = await call<Hit[]>(`/api/search?q=${encodeURIComponent(q)}`);
    if (search.value.trim() !== q) return;
    list.replaceChildren(
      ...hits.map((p) => {
        const i = p.body.indexOf(q);
        const start = Math.max(0, i - 40);
        const snippet = h("span", { class: "thread-last" }, start > 0 ? "…" : "", p.body.slice(start, i), h("mark", {}, q), p.body.slice(i + q.length, i + q.length + 120));
        const b = h(
          "button",
          { class: "thread-item", type: "button" },
          h("span", { class: "hit-title" }, titleOf(p.first_body)),
          h("span", { class: "thread-time" }, formatTime(p.created_at)),
          i >= 0 ? snippet : h("span", { class: "thread-last" }, p.body.slice(0, 160)),
          h("span", { class: "thread-meta" }, h("span", {}, displayName(p.author))),
        );
        b.addEventListener("click", () => (go(`#/t/${p.thread_id}?seq=${p.seq}`)));
        return h("li", {}, b);
      }),
    );
    empty.textContent = "一致する投稿はありません";
    empty.hidden = hits.length > 0;
  };

  const refresh = () => (search.value.trim() ? showHits(search.value.trim()) : showThreads());
  let timer: number | undefined;
  search.addEventListener("input", () => {
    listQuery = search.value;
    segments.hidden = !!search.value.trim();
    clearTimeout(timer);
    timer = window.setTimeout(refresh, 250);
  });
  segments.hidden = !!listQuery.trim();
  for (const [btn, state] of [[segOpen, "open"], [segClosed, "closed"]] as const) {
    btn.addEventListener("click", () => {
      listState = state;
      segOpen.setAttribute("aria-pressed", String(state === "open"));
      segClosed.setAttribute("aria-pressed", String(state === "closed"));
      showThreads();
    });
  }

  const bar = h(
    "header",
    { class: "bar", "data-root": "true" },
    h("h1", { class: "bar-title" }, "スレッド"),
    projectPicker(),
  );
  const tools = h("div", { class: "list-tools" }, h("label", { class: "search" }, icon("search"), search), segments);
  const onFrame = () => !search.value.trim() && showThreads();
  listeners.add(onFrame);
  mount(h("div", { class: "screen" }, bar, h("main", { class: "scroll" }, tools, list, empty), h("div")), () => listeners.delete(onFrame));
  refresh();
}

// 新しいスレッドは、リポジトリを選んだらすぐ空のチャットに入る。題や最初の投稿を入れる画面は挟まない。
function projectPicker() {
  const select = h("select", { class: "text-button project-picker", "aria-label": "新しいスレッドのリポジトリ" }, h("option", { value: "", selected: true, disabled: true }, "新しいスレッド")) as HTMLSelectElement;
  call<string[]>("/api/projects").then((names) => {
    if (names.length === 0) select.append(h("option", { value: "", disabled: true }, "リポジトリが登録されていません"));
    for (const n of names) select.append(h("option", { value: n }, n));
  });
  select.addEventListener("change", () => select.value && go(`#/new/${encodeURIComponent(select.value)}`));
  return select;
}

function composer(onSend: (text: string, files: File[]) => Promise<void>, placeholder: string) {
  const files: File[] = [];
  const textarea = h("textarea", { id: "reply", rows: "1", placeholder, "aria-label": placeholder }) as HTMLTextAreaElement;
  const tray = h("div", { class: "tray", hidden: true });
  const picker = h("input", { type: "file", multiple: true, hidden: true }) as HTMLInputElement;
  const send = iconButton("send", "送信", () => submit(), "icon-button composer-send") as HTMLButtonElement;
  const add = iconButton("plus", "ファイルを添付", () => picker.click());
  const box = h("div", { class: "composer" }, tray, add, textarea, send);

  const sync = () => {
    send.disabled = !textarea.value.trim() && files.length === 0;
    textarea.style.height = "auto";
    if (textarea.scrollHeight > 0) textarea.style.height = `${textarea.scrollHeight}px`;
    tray.hidden = files.length === 0;
    tray.replaceChildren(
      ...files.map((f, i) => {
        const item = h("span", { class: "tray-item" }, h("span", {}, f.name));
        item.append(iconButton("close", `${f.name}を外す`, () => { files.splice(i, 1); sync(); }));
        return item;
      }),
    );
  };
  const submit = async () => {
    if (send.disabled) return;
    send.disabled = true;
    try {
      await onSend(textarea.value.trim(), files.splice(0));
      textarea.value = "";
    } finally {
      sync();
    }
  };
  picker.addEventListener("change", () => {
    files.push(...Array.from(picker.files ?? []));
    picker.value = "";
    sync();
  });
  textarea.addEventListener("input", sync);
  textarea.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
  });
  sync();
  return { el: h("div", { class: "composer-wrap" }, box, picker), focus: () => textarea.focus() };
}

async function uploadAll(threadId: string, files: File[]) {
  const parts: string[] = [];
  for (const f of files) {
    const r = await call<{ markdown: string }>(`/api/threads/${threadId}/attachments?name=${encodeURIComponent(f.name)}`, {
      method: "POST",
      headers: { "Content-Type": f.type || "application/octet-stream" },
      body: f,
    });
    parts.push(r.markdown);
  }
  return parts;
}

// id がないときは、まだ作っていないスレッドの画面で、最初の投稿を送った時点で draftProject のスレッドを作る。
async function threadScreen(id: string | null, focusSeq?: number, draftProject?: string) {
  const { thread, posts } = id ? await call<{ thread: Thread; posts: Post[] }>(`/api/threads/${id}`) : { thread: null, posts: [] as Post[] };
  const project = thread?.project ?? draftProject ?? null;
  let last = 0;
  let state = thread?.state ?? "open";
  const list = h("div", { class: "posts" });
  const scroller = h("main", { class: "scroll" }, list);
  const stateButton = h("button", { class: "text-button", type: "button" });
  const closedNote = h("p", { class: "closed-note" }, "閉じたスレッドです");

  const renderPost = (p: Post) =>
    h(
      "article",
      { class: "post", "data-mine": String(p.author === me), "data-seq": String(p.seq), id: `p${p.seq}` },
      h(
        "div",
        { class: "post-head" },
        avatar(p.author),
        h("span", { class: "post-author", "data-kind": profileOf(p.author).kind }, displayName(p.author)),
        h("time", { datetime: new Date(p.created_at).toISOString() }, formatTime(p.created_at)),
      ),
      profileOf(p.author).kind === "human" ? renderHumanBody(p) : renderBody(p),
    );
  const nearBottom = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120;
  // 画像が後から読み込まれて高さが変わっても、最下部を見ていたなら最下部に留める。
  let stick = !focusSeq;
  scroller.addEventListener("scroll", () => (stick = nearBottom()), { passive: true });
  scroller.addEventListener("load", () => { if (stick) scroller.scrollTop = scroller.scrollHeight; }, true);
  const append = (ps: Post[], stick: boolean) => {
    for (const p of ps) if (p.seq > last) { list.append(renderPost(p)); last = p.seq; }
    if (stick) scroller.scrollTop = scroller.scrollHeight;
  };

  const box = composer(async (text, files) => {
    const created = !id;
    if (!id) id = (await postJson<{ thread: Thread }>("/api/threads", { project })).thread.id;
    const embeds = await uploadAll(id, files);
    const body = [text, ...embeds].filter(Boolean).join("\n\n");
    const p = await postJson<Post>(`/api/threads/${id}/posts`, { body });
    if (created) return go(`#/t/${id}`, { replace: true });
    append([p], true);
  }, id ? "返信を入力" : "最初の投稿を入力");

  const syncState = () => {
    stateButton.textContent = state === "open" ? "閉じる" : "開き直す";
    box.el.hidden = state === "closed";
    closedNote.hidden = state === "open";
  };
  stateButton.addEventListener("click", async () => {
    state = state === "open" ? "closed" : "open";
    await postJson(`/api/threads/${id}/state`, { state });
    syncState();
  });

  const onFrame = async (f: Frame) => {
    if (f.type === "post" && f.thread_id === id && f.seq > last) {
      const stick = nearBottom();
      const r = await call<{ posts: Post[] }>(`/api/threads/${id}?after=${last}`);
      append(r.posts, stick);
    }
    if (f.type === "thread" && f.id === id) {
      state = f.state as Thread["state"];
      syncState();
    }
  };
  listeners.add(onFrame);

  const bar = h(
    "header",
    { class: "bar" },
    iconButton("back", "一覧へ戻る", () => go("#/")),
    h("h1", { class: "bar-title" }, id ? titleOf(posts[0]?.body ?? null) : "新しいスレッド", project ? h("span", { class: "bar-sub" }, project) : null),
    id ? stateButton : h("span"),
  );
  mount(h("div", { class: "screen" }, bar, scroller, h("footer", {}, box.el, closedNote)), () => listeners.delete(onFrame));
  syncState();
  append(posts, false);
  const target = focusSeq ? document.getElementById(`p${focusSeq}`) : null;
  if (target) target.scrollIntoView({ block: "center" });
  else scroller.scrollTop = scroller.scrollHeight;
  if (!id) box.focus();
}

async function route() {
  if (!apiKey) return loginScreen();
  if (!me) {
    me = (await call<{ name: string }>("/api/me")).name;
    profiles = new Map((await call<Profile[]>("/api/participants")).map((p) => [p.name, p]));
  }
  connectFeed();
  const m = here().match(/^#\/t\/([\w]+)(?:\?seq=(\d+))?/);
  if (m) return threadScreen(m[1], m[2] ? Number(m[2]) : undefined);
  const draft = here().match(/^#\/new\/(.+)$/);
  if (draft) return threadScreen(null, undefined, decodeURIComponent(draft[1]));
  return listScreen();
}
if (!memoryRouter) window.addEventListener("hashchange", route);
route();
