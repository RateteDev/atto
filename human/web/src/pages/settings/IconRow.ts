import { call } from "../../client/api";
import { createAvatar } from "../../client/profiles";
import { createSettingsRow } from "../../components/SettingsRow";

/** アイコンは長辺256pxのPNGに縮めてから送り、スマートフォンの写真をそのまま置かない。 */
async function shrinkIcon(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 256 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("画像を変換できませんでした"))), "image/png"));
}

export type IconRow = {
  row: HTMLElement;
  picker: HTMLInputElement;
  refresh: () => void;
};

export function createIconRow(participant: string, onError: (e: unknown) => void): IconRow {
  const picker = document.createElement("input");
  picker.type = "file";
  picker.accept = "image/*";
  picker.hidden = true;
  const row = createSettingsRow({ kind: "action", label: "アイコンを変える" }, () => picker.click()).element;
  row.classList.add("settings-avatar-row");
  const refresh = () => {
    row.querySelector(".avatar")?.remove();
    row.prepend(createAvatar(participant));
  };
  refresh();
  picker.addEventListener("change", async () => {
    const file = picker.files?.[0];
    picker.value = "";
    if (!file) return;
    try {
      await call(`/api/participants/${participant}/icon`, { method: "PUT", headers: { "Content-Type": "image/png" }, body: await shrinkIcon(file) });
    } catch (e) {
      onError(e);
    }
  });
  return { row, picker, refresh };
}
