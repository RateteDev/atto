import type { ZoomTarget } from "../article/figures";
import { call } from "./api";

export type AttachmentInfo = { id: string; name: string; mime: string; size: number | null };

/**
 * 添付の映し方と、文字を折り返すかどうか。
 * エージェントはログもMarkdownも text/plain で上げることが多く、種類の情報では見分けられないので、拡張子で決める。
 * - markdown：開くと描いて見せる。プレビューは生の文字で折り返す。
 * - prose：文章として折り返す。
 * - code：ログ・データ・コード。行の頭が揃っていることに意味があるので折り返さず、横に送る。
 */
export type FileKind = "image" | "html" | "markdown" | "prose" | "code" | "other";

const CODE_EXTENSIONS = new Set([
  "log", "csv", "tsv", "json", "jsonl", "ndjson", "yaml", "yml", "toml", "xml", "ini", "env", "sql", "diff", "patch",
  "ts", "tsx", "js", "jsx", "mjs", "cjs", "py", "rb", "go", "rs", "java", "kt", "kts", "swift", "c", "h", "cc", "cpp", "hpp",
  "cs", "php", "sh", "bash", "zsh", "fish", "ps1", "css", "scss", "vue", "svelte", "lua", "dart", "gradle", "proto",
]);
const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif", "svg", "bmp"]);
const ARCHIVE_EXTENSIONS = new Set(["zip", "gz", "tgz", "tar", "7z", "rar", "bz2", "xz", "zst"]);

export const extensionOf = (name: string) => /\.([^./]+)$/.exec(name)?.[1]?.toLowerCase() ?? "";

export function fileKindOf(name: string, mime = ""): FileKind {
  const ext = extensionOf(name);
  if (IMAGE_EXTENSIONS.has(ext) || mime.startsWith("image/")) return "image";
  if (ext === "html" || ext === "htm" || mime === "text/html") return "html";
  if (ext === "md" || ext === "markdown" || mime === "text/markdown") return "markdown";
  if (CODE_EXTENSIONS.has(ext)) return "code";
  if (ext === "txt" || mime.startsWith("text/")) return "prose";
  return "other";
}

export const isArchive = (name: string) => ARCHIVE_EXTENSIONS.has(extensionOf(name));

/** プレビューのために中身を丸ごと読むのは、この大きさまで。超えたものはカードにして、開くか保存するかを選ばせる。 */
export const PREVIEW_MAX_BYTES = 2 * 1024 * 1024;

// 添付は本文から attachments/<ID>/<名前> の相対パスで参照する。鍵付きで読み、ページ内のURLに替える。
const ATTACHMENT = /^attachments\/([\w]+)(?:\/[^?#]*)?$/;
export const attachmentId = (ref: string | null) => (ref ? (ATTACHMENT.exec(ref)?.[1] ?? null) : null);

export function attachmentName(ref: string): string | null {
  const written = /^attachments\/\w+\/([^?#]+)$/.exec(ref)?.[1];
  return written ? decodeURIComponent(written) : null;
}

const blobs = new Map<string, Promise<Blob>>();
const blobUrls = new Map<string, Promise<string>>();
const infos = new Map<string, Promise<AttachmentInfo>>();

export function attachmentBlob(id: string): Promise<Blob> {
  let p = blobs.get(id);
  if (!p) {
    p = fetch(`/api/attachments/${id}`).then((r) => {
      if (!r.ok) throw new Error(`attachment ${id}: ${r.status}`);
      return r.blob();
    });
    // 読めなかったものは覚えず、次に開いたときに読み直す。
    p.catch(() => blobs.delete(id));
    blobs.set(id, p);
  }
  return p;
}

export function attachmentUrl(id: string): Promise<string> {
  let p = blobUrls.get(id);
  if (!p) {
    p = attachmentBlob(id).then((b) => URL.createObjectURL(b));
    p.catch(() => blobUrls.delete(id));
    blobUrls.set(id, p);
  }
  return p;
}

export function attachmentInfo(id: string): Promise<AttachmentInfo> {
  let p = infos.get(id);
  if (!p) {
    p = call<AttachmentInfo>(`/api/attachments/${id}/info`);
    p.catch(() => infos.delete(id));
    infos.set(id, p);
  }
  return p;
}

/**
 * 端末へ保存する。サーバーが attachment の指定で返すので、ブラウザはページを離れずに保存し、
 * Androidのアプリは WebView のダウンロードの合図を受けて「ダウンロード」へ保存する。
 */
export function downloadAttachment(id: string): void {
  const a = document.createElement("a");
  a.href = `/api/attachments/${id}?download=1`;
  a.click();
}

export function formatSize(bytes: number | null): string {
  if (bytes === null) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** 添付を開く先。画面が、文字とHTMLを読む画面と、画像を拡大する画面を渡す。 */
type Openers = {
  document: (attachment: { id: string; name: string; kind: FileKind }) => Promise<void>;
  zoom: (target: ZoomTarget) => void;
};
let openers: Openers | null = null;
export function setAttachmentOpeners(next: Openers): void {
  openers = next;
}

/**
 * 添付を開く。HTMLと文字はアプリの中の画面で、画像は拡大の画面で開き、そのほかは保存する。
 * HTMLを新しいタブで開くと、このページと同じ出どころで動き、所有者のログイン状態でAPIを呼べてしまうので、タブでは開かない。
 */
export async function openAttachment(id: string, name: string, kind = fileKindOf(name)): Promise<void> {
  if (!openers) throw new Error("Attachment openers are not set");
  if (kind === "image") {
    openers.zoom({ kind: "image", source: await attachmentUrl(id), alt: name, download: () => downloadAttachment(id) });
  } else if (kind === "other") downloadAttachment(id);
  else await openers.document({ id, name, kind });
}
