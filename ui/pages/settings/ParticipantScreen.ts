import { call } from "../../client/api";
import { createAvatar } from "../../client/profiles";
import { dateText } from "../../client/format";
import type { Environment, Profile } from "../../client/types";
import { createSettingsButton } from "../../components/SettingsButton";
import { createSettingsTextField } from "../../components/SettingsField";
import { createSettingsGroup } from "../../components/SettingsGroup";
import { createSettingsRow } from "../../components/SettingsRow";
import { createScreenBody, STALE_NOTE, type SettingsScreen } from "./types";

export type ParticipantScreen = SettingsScreen & {
  /** 名前やアイコンが変わったら、示し直す。 */
  setProfile: (profile: Profile) => void;
  /** ログインしている環境。所有者の画面だけが、その中のブラウザを並べる。 */
  setEnvironments: (list: readonly Environment[]) => void;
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

/** 参加者の名前とアイコン。投稿の書き手として出る名前で、エージェントは@この名前で呼ばれる。 */
export function createParticipantScreen(
  initial: Profile,
  onError: (e: unknown) => void,
  /** 所有者の画面で渡す。所有者として書くPCのブラウザのログインを名前の下に並べ、押すとそのログインのページを開く。 */
  openBrowser?: (id: string) => void,
): ParticipantScreen {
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
      await call(`/api/participants/${profile.id}/icon`, { method: "PUT", headers: { "Content-Type": "image/png" }, body: await shrinkIcon(file) });
    } catch (e) {
      onError(e);
    }
  });
  const icon = createSettingsGroup({ rows: [iconRow.element] });

  const name = createSettingsTextField({ label: "名前", placeholder: "名前" });
  name.input.value = profile.name;
  name.input.maxLength = 40;
  const nameGroup = createSettingsGroup({
    title: "名前",
    rows: [name.element],
    note: profile.kind === "agent" ? "エージェントは、投稿の中で@この名前を書くと呼ばれます。" : "",
  });
  const save = createSettingsButton("保存", async () => {
    const value = name.input.value.trim();
    if (!value || value === profile.name) return;
    save.disabled = true;
    try {
      await call(`/api/participants/${profile.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: value }) });
    } catch (e) {
      onError(e);
    } finally {
      save.disabled = false;
    }
  });
  const browsers = createSettingsGroup({ title: "ログイン中のブラウザ" });
  if (openBrowser) browsers.setNote("読み込んでいます…");
  else browsers.element.hidden = true;
  const body = createScreenBody(icon.element, nameGroup.element, save, browsers.element);
  body.append(picker);
  return {
    title: profile.name,
    element: body,
    setProfile(next) {
      const edited = name.input.value !== profile.name;
      profile = next;
      if (!edited) name.input.value = next.name;
      showAvatar();
    },
    setEnvironments(list) {
      if (!openBrowser) return;
      const logins = list.filter((e) => e.kind === "browser");
      browsers.setRows(
        logins.map(
          (e) =>
            createSettingsRow(
              { kind: "navigate", label: e.name, description: e.stale ? STALE_NOTE : `最終利用 ${dateText(e.last_used_at)}` },
              () => openBrowser(e.id),
            ).element,
        ),
      );
      browsers.setNote(logins.length === 0 ? "ログインしているブラウザはありません。" : "");
    },
  };
}
