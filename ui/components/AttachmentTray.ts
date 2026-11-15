import { createFileNameLabel } from "./FileNameLabel";
import { createIcon } from "./Icon";
import "./AttachmentTray.css";

/** 送る前の、または送った添付。画像の縮小プレビューは、鍵付きで読み終えてから届くことがある。 */
export type Attachment = {
  id: string;
  name: string;
  kind: "image" | "file";
  previewUrl: string | Promise<string> | null;
};

export type AttachmentTray = {
  element: HTMLElement;
  /** 送信前の添付に合わせる。すでにある項目は作り直さず、画像の再読み込みを避ける。 */
  set: (attachments: readonly Attachment[]) => void;
};

/** 画像として示せないものは、読めたかどうかを示さず、選んだファイルとして名前だけを示す。 */
function createFileFace(attachment: Attachment): HTMLElement {
  const file = document.createElement("div");
  file.className = "attachment-file";
  const name = document.createElement("span");
  name.className = "attachment-name";
  name.textContent = attachment.name;
  file.append(createIcon(attachment.kind === "image" ? "photo" : "file"), name);
  return file;
}

/**
 * 添付1件のタイル。画像は縮小プレビューの右下に名前の札を重ね、そのほかは名前で示す。onRemoveがあれば右上の×で外せ、無ければ送った添付の表示である。
 * プレビューを取れなかった画像は、名前のタイルへ替える。
 */
export function createAttachmentTile(
  attachment: Attachment,
  onRemove?: (id: string) => void,
): HTMLElement {
  const tile = document.createElement("li");
  tile.className = "attachment-tile";
  const previewable = attachment.kind === "image" && attachment.previewUrl;
  tile.dataset.kind = previewable ? "image" : "file";
  if (previewable) {
    const preview = document.createElement("img");
    preview.className = "attachment-preview";
    preview.alt = attachment.name;
    void Promise.resolve(previewable).then((url) => (preview.src = url));
    preview.addEventListener(
      "error",
      () => {
        tile.dataset.kind = "file";
        // 名前のタイルは名前を中に書くので、重ねた札は外す。
        tile.querySelector(".file-name-label")?.remove();
        preview.replaceWith(createFileFace(attachment));
      },
      { once: true },
    );
    tile.append(preview, createFileNameLabel(attachment.name));
  } else tile.append(createFileFace(attachment));
  if (onRemove) {
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "attachment-remove pressable";
    const label = `${attachment.name}を外す`;
    remove.setAttribute("aria-label", label);
    remove.title = label;
    remove.append(createIcon("close"));
    // 押下で入力欄のフォーカスが外れると、操作列が畳まれて位置が動き、clickが届かないため、フォーカスを動かさない。
    remove.addEventListener("pointerdown", (event) => event.preventDefault());
    remove.addEventListener("click", () => onRemove(attachment.id));
    tile.append(remove);
  }
  return tile;
}

/** 入力欄の上に並べる、送信前の添付の一覧。画像は縮小プレビュー、そのほかは名前のタイルで示し、右上の×で外す。 */
export function createAttachmentTray(
  onRemove: (id: string) => void,
): AttachmentTray {
  const tray = document.createElement("ul");
  tray.className = "attachment-tray";
  tray.setAttribute("aria-label", "添付");
  tray.hidden = true;
  const tiles = new Map<string, HTMLElement>();
  return {
    element: tray,
    set(attachments) {
      const ids = new Set(attachments.map((item) => item.id));
      for (const [id, tile] of tiles) {
        if (ids.has(id)) continue;
        tile.remove();
        tiles.delete(id);
      }
      attachments.forEach((attachment, index) => {
        let tile = tiles.get(attachment.id);
        if (!tile) {
          tile = createAttachmentTile(attachment, onRemove);
          tiles.set(attachment.id, tile);
        }
        // 置き直すと出てくる動きが流れ直すので、位置が合っているタイルには触らない。
        if (tray.children[index] !== tile) tray.insertBefore(tile, tray.children[index] ?? null);
      });
      tray.hidden = attachments.length === 0;
    },
  };
}
