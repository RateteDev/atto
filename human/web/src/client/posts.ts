import DOMPurify from "dompurify";
import { Marked } from "marked";
import { renderMarkdownBody, renderPreparedBody } from "../article/body";
import { enhanceMermaid } from "../article/mermaid";
import type { ZoomTarget } from "../article/figures";
import { embedMarkdown } from "@atto/article/markdown";
import { createAttachmentPreview } from "../components/AttachmentPreview";
import { attoRouteOf, createAttoLink } from "../components/AttoLink";
import { type Attachment, createAttachmentTile } from "../components/AttachmentTray";
import { createFileNameLabel } from "../components/FileNameLabel";
import { call } from "./api";
import { attachmentId, attachmentInfo, attachmentName, attachmentUrl, downloadAttachment, openAttachment } from "./attachments";
import { firstLine } from "@atto/shared/title";
import { ownerName, scan, showOwnerAlias } from "./profiles";
import { go } from "./router";
import type { Post, ThreadPage, ThreadSummary } from "./types";

/** 添付を上げ、本文に埋め込む行を返す。添付はスレッドに結び付かないので、スレッドを立てる最初の投稿より先にも上げられる。埋め込みの書き方はyomiloの規約に合わせ、画面が決める。 */
export async function uploadAll(files: File[]): Promise<string[]> {
  const lines: string[] = [];
  for (const f of files) {
    const r = await uploadAttachment(f);
    lines.push(embedMarkdown(r.id, r.name, r.mime));
  }
  return lines;
}

export const uploadAttachment = (file: File) =>
  call<{ id: string; name: string; mime: string }>(`/api/attachments?name=${encodeURIComponent(file.name)}`, {
    method: "POST",
    headers: { "Content-Type": file.type || "application/octet-stream" },
    body: file,
  });

/** 本文の@呼びかけを目立たせる。コードとリンクの中は呼びかけとして扱わない。 */
export function highlightMentions(root: HTMLElement): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const targets: Text[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (node.data.includes("@") && !node.parentElement?.closest("pre, code, a, .mention")) targets.push(node);
  }
  for (const node of targets) {
    const parts = mentionParts(node.data, "mention", true);
    if (parts) node.replaceWith(...parts);
  }
}

const POST_REF = /(^|[^A-Za-z0-9_&/])#([1-9]\d{0,8})(?![A-Za-z0-9_])/g;

/** 本文中の #123 表記を、同じスレッド内の該当発言へのリンクにする。コードや既存のリンクの中は触らない。 */
export function linkifyPostRefs(root: HTMLElement, threadId: string): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const targets: Text[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (node.data.includes("#") && !node.parentElement?.closest("pre, code, a, .mention")) targets.push(node);
  }
  for (const node of targets) {
    const text = node.data;
    POST_REF.lastIndex = 0;
    const parts: (string | Node)[] = [];
    let last = 0;
    for (const m of text.matchAll(POST_REF)) {
      const lead = m[1]!;
      const num = m[2]!;
      const start = m.index + lead.length;
      const end = m.index + m[0].length;
      if (start > last) parts.push(text.slice(last, start));
      const seq = Number(num);
      const a = document.createElement("a");
      a.className = "atto-seq-link";
      a.href = `#/t/${threadId}?seq=${seq}`;
      a.textContent = `#${num}`;
      a.addEventListener("click", (e) => {
        e.preventDefault();
        go({ view: "thread", id: threadId, seq });
      });
      parts.push(a);
      last = end;
    }
    if (parts.length > 0) {
      if (last < text.length) parts.push(text.slice(last));
      node.replaceWith(...parts);
    }
  }
}

export function mentionParts(text: string, className: string, showAlias: boolean): (string | Node)[] | null {
  const found = scan(text);
  const hits = [...found.mentions.map((m) => ({ ...m, unknown: false })), ...found.unknown.map((m) => ({ ...m, alias: false, unknown: true }))].sort((a, b) => a.start - b.start);
  if (hits.length === 0) return null;
  const parts: (string | Node)[] = [];
  let last = 0;
  for (const hit of hits) {
    parts.push(text.slice(last, hit.start));
    const mention = document.createElement("span");
    mention.className = className;
    if (hit.unknown) mention.dataset.unknown = "true";
    mention.textContent = showAlias && hit.alias ? `@${ownerName()}` : text.slice(hit.start, hit.end);
    parts.push(mention);
    last = hit.end;
  }
  parts.push(text.slice(last));
  return parts;
}

/** 所有者の吹き出しはMarkdownとして描かないが、URLだけは押せるリンクにする。 */
function linkify(text: string): (string | Node)[] {
  const parts: (string | Node)[] = [];
  let last = 0;
  for (const m of text.matchAll(/https?:\/\/[^\s<>"'）」】]+/g)) {
    parts.push(text.slice(last, m.index));
    last = m.index + m[0].length;
    const route = attoRouteOf(m[0]);
    if (route) {
      parts.push(createAttoLink(m[0], route, pageTitle));
      continue;
    }
    const a = document.createElement("a");
    a.href = m[0];
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = m[0];
    parts.push(a);
  }
  parts.push(text.slice(last));
  return parts;
}

// 人の投稿は改行をそのまま残した吹き出しにし、添付は吹き出しの上にタイルで並べる。
const EMBED_LINE = /^(?:::(image|video)\{src="(attachments\/[^"]+)"[^}]*\}|!?\[([^\]]*)\]\((attachments\/[^)\s]+)\))[ \t]*$/;
/** 添付を埋め込む行なら、その添付のIDと行の読み取りを返す。 */
function embedOf(line: string): { m: RegExpExecArray; id: string } | null {
  const m = EMBED_LINE.exec(line.trim());
  const id = m ? attachmentId(m[2] ?? m[4] ?? null) : null;
  return m && id ? { m, id } : null;
}

/** 本文に埋め込んだ添付。行は本文に書かれたままの文で、直した本文へそのまま戻せる。 */
export type Embed = { line: string; attachment: Attachment };

/** 所有者の本文を、吹き出しに出す文と、添付を埋め込む行に分ける。投稿を直すときは、文と添付をそれぞれ入力欄へ渡す。 */
export function splitHumanBody(body: string): { text: string; embeds: Embed[] } {
  const text: string[] = [];
  const embeds: Embed[] = [];
  for (const line of body.split("\n")) {
    const embed = embedOf(line);
    if (!embed) {
      text.push(line);
      continue;
    }
    const { m, id } = embed;
    const image = m[1] === "image" || (m[1] === undefined && line.trim().startsWith("!"));
    const name = decodeURIComponent(m[3] || (m[2] ?? "").split("/").pop() || "ファイル");
    embeds.push({ line, attachment: { id, name, kind: image ? "image" : "file", previewUrl: image ? attachmentUrl(id) : null } });
  }
  return { text: text.join("\n").trim(), embeds };
}

/** 直した文と残す添付の行から、本文を組み立て直す。並べ方は送るときと同じにする。 */
export const joinHumanBody = (text: string, embeds: readonly string[]): string => [text.trim(), ...embeds].filter(Boolean).join("\n\n");

export function renderHumanBody(post: Post, zoom: (target: ZoomTarget) => void): HTMLElement {
  const tiles: HTMLElement[] = [];
  const text: string[] = [];
  for (const line of post.body.split("\n")) {
    const embed = embedOf(line);
    if (!embed) {
      text.push(line);
      continue;
    }
    const { m, id } = embed;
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
      if (preview?.src) zoom({ kind: "image", source: preview.src, alt: name, download: () => downloadAttachment(id) });
      else await openAttachment(id, name);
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
    bubble.append(...linkify(body));
    highlightMentions(bubble);
    linkifyPostRefs(bubble, post.thread_id);
    wrap.append(bubble);
  }
  return wrap;
}

// 添付を指す画像や動画の src は、そのままでは鍵なしで読みに行って失敗する。
// 消毒の段階で src を外して印に移し、描いたあとで鍵付きで読む。要素を作った時点で読み込みが始まるため、描いた後に外すのでは遅い。
DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  const src = node.getAttribute?.("src");
  if (!src || !attachmentId(src) || !/^(IMG|VIDEO|SOURCE)$/.test(node.nodeName)) return;
  node.removeAttribute("src");
  node.setAttribute("data-attachment-src", src);
});

// エージェントの本文。描画準備があればyomiloの描画で、無ければ通常のMarkdownで描く。
const marked = new Marked({ gfm: true, breaks: true });
export function renderAgentBody(post: Post, zoom: (target: ZoomTarget) => void): HTMLElement {
  const asMarkdown = () =>
    // style属性は外し、エージェントの本文が画面の見た目を書き換えられないようにする。
    renderMarkdownBody(
      DOMPurify.sanitize(marked.parse(post.body) as string, { ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|attachments\/|#)/i, FORBID_ATTR: ["style"] }),
    );
  let div: HTMLElement;
  try {
    div = post.prepared ? renderPreparedBody(post.prepared, zoom) : asMarkdown();
  } catch (error) {
    // 描画部が受け付けない本文（固定色のSVGなど）は、投稿ごと消さずに通常のMarkdownで出す。
    console.warn("article render failed", error);
    div = asMarkdown();
  }
  div.classList.add("post-body");
  enhanceMermaid(div, zoom);
  // 本文に置ける入力欄は、Markdownのチェック付きの箇条書きだけである。サニタイズで type が外れて文字の欄になるので、押せないチェックに戻す。
  for (const input of div.querySelectorAll("input")) {
    input.type = "checkbox";
    input.disabled = true;
  }
  highlightMentions(div);
  linkifyPostRefs(div, post.thread_id);
  labelFigureImages(div);
  const placements: Placement[] = [];
  for (const el of div.querySelectorAll<HTMLImageElement | HTMLVideoElement | HTMLSourceElement>(
    "img[src], video[src], source[src], [data-attachment-src]",
  )) {
    const id = attachmentId(el.getAttribute("src") ?? el.dataset.attachmentSrc ?? null);
    if (!id) continue;
    // yomiloの図は拡大の仕組みを持つのでそのままにし、Markdownの画像は添付のプレビューにそろえる。
    if (el instanceof HTMLImageElement && !el.closest("figure")) {
      placements.push({ ref: el, preview: createAttachmentPreview(id, el.alt || "画像") });
      continue;
    }
    el.removeAttribute("src");
    void attachmentUrl(id).then((u) => (el.src = u));
  }
  for (const a of div.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    const href = a.getAttribute("href");
    const id = attachmentId(href);
    if (id) {
      const name = attachmentName(href!) ?? (a.textContent?.trim() || "添付");
      a.removeAttribute("href");
      a.classList.add("attachment-link");
      a.tabIndex = 0;
      a.setAttribute("role", "button");
      a.addEventListener("click", () => void openAttachment(id, name));
      placements.push({ ref: a, preview: createAttachmentPreview(id, name) });
    } else if (href && attoRouteOf(href)) {
      const route = attoRouteOf(href)!;
      if (a.textContent?.trim() === href) a.replaceWith(createAttoLink(href, route, pageTitle));
      else {
        a.dataset.internal = "true";
        a.addEventListener("click", (e) => {
          e.preventDefault();
          go(route);
        });
      }
    } else if (/^https?:/.test(a.getAttribute("href") ?? "")) {
      a.target = "_blank";
      a.rel = "noopener noreferrer";
    } else if (/^#(?!\/)/.test(href ?? "")) a.removeAttribute("href");
  }
  placePreviews(placements);
  return div;
}

/**
 * 図として置いた添付の画像の右下に、ファイル名の札を重ねる。ほかの添付のプレビューと同じく、右下を見れば名前が分かるようにする。
 * 札を画像の上だけに重ねるため、画像を枠で包む。図の説明は枠の外の下に残る。
 * 描画準備を通った画像は、鍵付きで読むURL（/api/attachments/ID）になっていて名前を持たないので、添付の情報から名前を読む。
 */
function labelFigureImages(root: HTMLElement): void {
  for (const img of root.querySelectorAll<HTMLImageElement>("figure.media > img")) {
    const src = img.getAttribute("src") ?? img.dataset.attachmentSrc ?? "";
    const id = attachmentId(src) ?? /^\/api\/attachments\/(\w+)/.exec(src)?.[1];
    if (!id) continue;
    const frame = document.createElement("span");
    frame.className = "media-frame";
    img.replaceWith(frame);
    frame.append(img);
    const written = /^attachments\/\w+\/([^?#]+)/.exec(src)?.[1];
    if (written) frame.append(createFileNameLabel(decodeURIComponent(written)));
    else
      void attachmentInfo(id)
        .then((info) => frame.append(createFileNameLabel(info.name)))
        .catch((error) => console.warn("attachment name failed", id, error));
  }
}

type Placement = { ref: HTMLElement; preview: HTMLElement };

/**
 * 添付は必ずプレビューかカードで見せる。段落に添付だけが書かれていれば、段落をプレビューに置き換える。
 * 文の途中に書かれていれば、文を切らないよう参照はそのまま残し、その段落（箇条書きなら項目、表なら表）のすぐ下に置く。
 * 同じ段落に複数あれば、書かれた順に並べる。
 */
function placePreviews(placements: Placement[]): void {
  placements.sort((a, b) => (a.ref.compareDocumentPosition(b.ref) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  const groups = new Map<Element, Placement[]>();
  for (const p of placements) {
    const block = p.ref.closest("table, li, p, blockquote, h1, h2, h3, h4, h5, h6");
    if (!block) p.ref.replaceWith(p.preview);
    else groups.set(block, [...(groups.get(block) ?? []), p]);
  }
  for (const [block, items] of groups) {
    const refs = new Set<Node>(items.map((p) => p.ref));
    const previews = items.map((p) => p.preview);
    const onlyAttachments = block.tagName === "P" && [...block.childNodes].every((n) => refs.has(n) || n.nodeName === "BR" || !n.textContent?.trim());
    if (onlyAttachments) block.replaceWith(...previews);
    else if (block.tagName === "LI") block.append(...previews);
    else block.after(...previews);
  }
}

// 一覧や検索の抜粋。Markdownの記号を出さず、画像は[画像]、表は値だけにする。
export function plainText(md: string): string {
  md = showOwnerAlias(md)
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

export function derivedTitle(firstBody: string | null): string {
  const line = firstLine(firstBody);
  return line && plainText(line);
}

const pageTitle = (page: ThreadPage): string => titleOf({ title: page.thread.title, first_body: page.posts[0]?.body ?? null });

export function titleOf({ title, first_body }: Pick<ThreadSummary, "title" | "first_body">): string {
  return title || derivedTitle(first_body) || UNTITLED;
}
