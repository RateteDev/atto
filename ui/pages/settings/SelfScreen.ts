import { MAX_NAME_LENGTH } from "../../../shared/profile";
import { call } from "../../client/api";
import { createAvatar } from "../../client/profiles";
import type { Profile } from "../../client/types";
import { createSettingsButton } from "../../components/SettingsButton";
import { createSettingsSelectField, createSettingsTextField } from "../../components/SettingsField";
import { createSettingsGroup } from "../../components/SettingsGroup";
import { createSettingsRow } from "../../components/SettingsRow";
import { createScreenBody, type SettingsScreen } from "./types";

export type SelfScreen = SettingsScreen & {
  /** 名前やアイコンが変わったら、示し直す。 */
  setProfile: (profile: Profile) => void;
};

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

export function createSelfScreen(initial: Profile, onError: (e: unknown) => void): SelfScreen {
  let profile = initial;
  const picker = document.createElement("input");
  picker.type = "file";
  picker.accept = "image/*";
  picker.hidden = true;
  const iconRow = createSettingsRow({ kind: "action", label: "アイコンを変える" }, () => picker.click());
  iconRow.element.classList.add("settings-avatar-row");
  const showAvatar = () => {
    iconRow.element.querySelector(".avatar")?.remove();
    iconRow.element.prepend(createAvatar(profile.id));
  };
  showAvatar();
  picker.addEventListener("change", async () => {
    const file = picker.files?.[0];
    picker.value = "";
    if (!file) return;
    try {
      await call("/api/me/icon", { method: "PUT", headers: { "Content-Type": "image/png" }, body: await shrinkIcon(file) });
    } catch (e) {
      onError(e);
    }
  });
  const icon = createSettingsGroup({ rows: [iconRow.element] });

  const name = createSettingsTextField({ label: "名前", placeholder: "名前" });
  name.input.value = profile.name;
  name.input.maxLength = MAX_NAME_LENGTH;
  const nameGroup = createSettingsGroup({ title: "名前", rows: [name.element] });
  const save = createSettingsButton("保存", async () => {
    const value = name.input.value.trim();
    if (!value || value === profile.name) return;
    save.disabled = true;
    try {
      await call("/api/me", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: value }) });
    } catch (e) {
      onError(e);
    } finally {
      save.disabled = false;
    }
  });
  const zone = createSettingsSelectField({ label: "タイムゾーン", options: [...new Set([initial.time_zone!, "UTC", ...Intl.supportedValuesOf("timeZone")])] });
  zone.input.value = initial.time_zone!;
  zone.input.addEventListener("change", async () => {
    try {
      await call("/api/me", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ time_zone: zone.input.value }) });
    } catch (e) {
      zone.input.value = profile.time_zone!;
      onError(e);
    }
  });
  const zoneGroup = createSettingsGroup({ title: "タイムゾーン", rows: [zone.element] });
  const body = createScreenBody(icon.element, nameGroup.element, save, zoneGroup.element);
  body.append(picker);
  return {
    title: profile.name,
    element: body,
    setProfile(next) {
      const edited = name.input.value !== profile.name;
      profile = next;
      if (!edited) name.input.value = next.name;
      zone.input.value = next.time_zone!;
      showAvatar();
    },
  };
}
