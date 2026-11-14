import DOMPurify from "dompurify";
import { Marked } from "marked";
import { renderMarkdownBody, renderPreparedBody } from "../article/body";
import type { ZoomTarget } from "../article/figures";
import { embedMarkdown } from "../article/markdown";
import { createAttachmentTile } from "../components/AttachmentTray";
import { createIcon } from "../components/Icon";
import { call } from "./api";
import type { Post } from "./types";

// 添付は本文から attachments/<ID>/<名前> の相対パスで参照する。鍵付きで読み、ページ内のURLに替える。
// attachment:<ID> は、サーバーが添付の応答で返す形で、これまでの所有者の投稿に残っている。投稿は直せないので読めるようにしておく。
const ATTACHMENT = /^(?:attachments\/([\w]+)(?:\/[^?#]*)?|attachment:([\w]+))$/;
const attachmentId = (ref: string | null) => {
  const m = ref ? ATTACHMENT.exec(ref) : null;
  return m ? (m[1] ?? m[2]) : null;
};
const blobUrls = new Map<string, Promise<string>>();
function attachmentUrl(id: string): Promise<string> {
  let p = blobUrls.get(id);
  if (!p) {
    p = fetch(`/api/attachments/${id}`).then(async (r) => URL.createObjectURL(await r.blob()));
    blobUrls.set(id, p);
  }
  return p;
}
const openAttachment = async (id: string) => window.open(await attachmentUrl(id), "_blank");

/** 添付を上げ、本文に埋め込む行を返す。埋め込みの書き方はyomiloの規約に合わせ、画面が決める。 */
export async function uploadAll(threadId: string, files: File[]): Promise<string[]> {
  const lines: string[] = [];
  for (const f of files) {
    const r = await call<{ id: string; name: string; mime: string }>(`/api/threads/${threadId}/attachments?name=${encodeURIComponent(f.name)}`, {
      method: "POST",
      headers: { "Content-Type": f.type || "application/octet-stream" },
      body: f,
    });
    lines.push(embedMarkdown(r.id, r.name, r.mime));
  }
  return lines;
}

// 人の投稿はMeplyの発言と同じく、改行をそのまま残した吹き出しにし、添付は吹き出しの上にタイルで並べる。
const EMBED_LINE = /^(?:::(image|video)\{src="(attachments\/[^"]+)"[^}]*\}|!?\[([^\]]*)\]\(((?:attachments\/|attachment:)[^)\s]+)\))[ \t]*$/;
export function renderHumanBody(post: Post, zoom: (target: ZoomTarget) => void): HTMLElement {
  const tiles: HTMLElement[] = [];
  const text: string[] = [];
  for (const line of post.body.split("\n")) {
    const m = EMBED_LINE.exec(line.trim());
    const id = m ? attachmentId(m[2] ?? m[4] ?? null) : null;
    if (!m || !id) {
      text.push(line);
      continue;
    }
    const name = decodeURIComponent(m[3] || (m[2] ?? "").split("/").pop() || "ファイル");
    const image = m[1] === "image" || (m[1] === undefined && line.trim().startsWith("!"));
    if (m[1] === "video") {
      const video = document.createElement("video");
      video.controls = true;
      video.preload = "metadata";
      void attachmentUrl(id).then((u) => (video.src = u));
      const item = document.createElement("li");
      item.className = "user-message-video";
      item.append(video);
      tiles.push(item);
      continue;
    }
    const tile = createAttachmentTile({ id, name, kind: image ? "image" : "file", previewUrl: image ? attachmentUrl(id) : null });
    tile.tabIndex = 0;
    tile.setAttribute("role", "button");
    tile.setAttribute("aria-label", image ? `${name}を拡大` : `${name}を開く`);
    const activate = async () => {
      const preview = tile.querySelector<HTMLImageElement>(".attachment-preview");
      if (preview?.src) zoom({ kind: "image", source: preview.src, alt: name });
      else await openAttachment(id);
    };
    tile.addEventListener("click", () => void activate());
    tile.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), void activate()));
    tiles.push(tile);
  }
  const wrap = document.createElement("div");
  wrap.className = "user-message";
  if (tiles.length > 0) {
    const list = document.createElement("ul");
    list.className = "user-message-attachments";
    list.append(...tiles);
    wrap.append(list);
  }
  const body = text.join("\n").trim();
  if (body) {
    const bubble = document.createElement("div");
    bubble.className = "user-message-bubble";
    bubble.textContent = body;
    wrap.append(bubble);
  }
  return wrap;
}

// エージェントの本文。描画準備があればyomiloの描画で、無ければ通常のMarkdownで描く。
const marked = new Marked({ gfm: true, breaks: true });
export function renderAgentBody(post: Post, zoom: (target: ZoomTarget) => void): HTMLElement {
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
    void attachmentUrl(id).then((u) => (el.src = u));
  }
  for (const a of div.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    const id = attachmentId(a.getAttribute("href"));
    if (id) {
      a.classList.add("file-link");
      a.prepend(createIcon("file"));
      a.removeAttribute("href");
      a.tabIndex = 0;
      a.addEventListener("click", () => void openAttachment(id));
    } else if (/^https?:/.test(a.getAttribute("href") ?? "")) {
      a.target = "_blank";
      a.rel = "noopener noreferrer";
    }
  }
  return div;
}

// 一覧や検索の抜粋。Markdownの記号を出さず、画像は[画像]、表は値だけにする。
export function plainText(md: string): string {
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

export const UNTITLED = "（まだ投稿がありません）";

// スレッドは題を持たないので、最初の投稿の最初の行を題として見せる。
export function titleOf(firstBody: string | null): string {
  const line = firstBody
    ?.split("\n")
    .map((l) => l.trim())
    .find((l) => l && !/^:{2,3}/.test(l));
  return (line && plainText(line)) || UNTITLED;
}
