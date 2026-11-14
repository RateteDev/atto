import {
  attachmentBlob,
  attachmentInfo,
  attachmentUrl,
  downloadAttachment,
  extensionOf,
  type FileKind,
  fileKindOf,
  formatSize,
  isArchive,
  openAttachment,
  PREVIEW_MAX_BYTES,
} from "../client/attachments";
import { createIcon } from "./Icon";
import "./AttachmentPreview.css";

/** 文字のプレビューに入れる行の数。4:3の枠に収まる分より多めに取り、下は薄れさせて切る。 */
const PREVIEW_LINES = 40;

/**
 * 投稿の中の添付1件。画像・HTML・文字は4:3の枠に中身を映し、右下にファイル名を薄く重ねる。押すと開く。
 * 映せないもの（zipなど）、大きすぎるもの、読めなかったものは、名前・種類・大きさのカードにし、押すと保存する。
 * 枠かカードかは、本文に書かれた名前から先に決め、読み込みの前後で形が変わらないようにする。
 */
export function createAttachmentPreview(id: string, name: string): HTMLElement {
  const kind = fileKindOf(name);
  if (kind === "other") return createAttachmentCard(id, name);
  const tile = document.createElement("div");
  tile.className = "attachment-preview-tile";
  tile.dataset.kind = kind;
  tile.tabIndex = 0;
  tile.setAttribute("role", "button");
  tile.setAttribute("aria-label", `${name}を開く`);
  const label = document.createElement("span");
  label.className = "attachment-preview-name";
  label.textContent = name;
  tile.append(label);
  const open = () => void openAttachment(id, name, kind);
  tile.addEventListener("click", open);
  tile.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), open()));
  void fill(tile, id, kind).catch((error) => {
    console.warn("attachment preview failed", id, error);
    tile.replaceWith(createAttachmentCard(id, name));
  });
  return tile;
}

async function fill(tile: HTMLElement, id: string, kind: FileKind): Promise<void> {
  const info = await attachmentInfo(id);
  if (info.size === null || info.size > PREVIEW_MAX_BYTES) throw new Error(`not previewed: size ${info.size}`);
  if (kind === "image") {
    const image = document.createElement("img");
    image.alt = "";
    image.src = await attachmentUrl(id);
    await image.decode();
    tile.prepend(image);
    return;
  }
  const text = await (await attachmentBlob(id)).text();
  if (kind === "html") {
    const frame = document.createElement("iframe");
    // 映すだけの枠なので、触れず、読み上げにも入れない。開いたときと同じく別の出どころとして動かす。
    frame.setAttribute("sandbox", "allow-scripts");
    frame.referrerPolicy = "no-referrer";
    frame.tabIndex = -1;
    frame.setAttribute("aria-hidden", "true");
    tile.prepend(frame);
    // 画面に入ってから描き、スレッドを開いたときに添付のページをまとめて動かさない。
    const seen = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      seen.disconnect();
      frame.srcdoc = text;
    });
    seen.observe(tile);
    return;
  }
  const pre = document.createElement("pre");
  pre.textContent = text.split("\n", PREVIEW_LINES).join("\n");
  tile.prepend(pre);
}

/** 保存するためのカード。右端の保存のアイコンで、押すと保存されることを示す。 */
export function createAttachmentCard(id: string, name: string): HTMLElement {
  const card = document.createElement("button");
  card.type = "button";
  card.className = "attachment-card";
  card.setAttribute("aria-label", `${name}を保存`);
  const icon = document.createElement("span");
  icon.className = "attachment-card-icon";
  icon.append(createIcon(isArchive(name) ? "fileZip" : "fileGeneric"));
  const label = document.createElement("span");
  label.className = "attachment-card-name";
  label.textContent = name;
  const meta = document.createElement("span");
  meta.className = "attachment-card-meta";
  const type = extensionOf(name).toUpperCase();
  meta.textContent = type;
  const save = createIcon("download");
  save.classList.add("attachment-card-save");
  card.append(icon, label, meta, save);
  card.addEventListener("click", () => downloadAttachment(id));
  void attachmentInfo(id).then(
    (info) => (meta.textContent = [type, formatSize(info.size)].filter(Boolean).join(" · ")),
    (error) => console.warn("attachment info failed", id, error),
  );
  return card;
}
