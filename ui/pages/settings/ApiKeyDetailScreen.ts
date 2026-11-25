import { dateText } from "../../client/format";
import type { ApiKey } from "../../client/types";
import type { ConfirmRequest } from "../../components/ConfirmDialog";
import { createSettingsGroup } from "../../components/SettingsGroup";
import { createSettingsInfoRow, createSettingsRow } from "../../components/SettingsRow";
import { createScreenBody, STALE_NOTE, type SettingsScreen } from "./types";

/** 発行したAPIキー1つのページ。取り消す操作はここにだけ置き、一覧の行を押しただけでは取り消されないようにする。 */
export function createApiKeyDetailScreen(
  entry: ApiKey,
  callbacks: {
    openParticipant: () => void;
    confirm: (request: ConfirmRequest) => void;
    onRemove: () => void;
  },
): SettingsScreen {
  const info = createSettingsGroup({
    rows: [
      createSettingsInfoRow({ label: "発行", value: dateText(entry.created_at) }).element,
      createSettingsInfoRow({ label: "最終利用", value: dateText(entry.last_used_at) }).element,
    ],
    note: entry.stale ? `${STALE_NOTE}。使わないなら取り消してください。` : "",
  });
  const participant = createSettingsGroup({
    rows: [createSettingsRow({ kind: "navigate", label: "名前とアイコン" }, callbacks.openParticipant).element],
  });
  const remove = createSettingsGroup({
    rows: [
      createSettingsRow({ kind: "danger", label: "キーを取り消す" }, () =>
        callbacks.confirm({
          title: `「${entry.name}」のキーを取り消す`,
          message: "このキーでは繋げなくなります。もう一度使うときは、キーを発行し直してください。",
          action: "取り消す",
          onConfirm: callbacks.onRemove,
        }),
      ).element,
    ],
  });
  return {
    title: entry.name,
    element: createScreenBody(info.element, participant.element, remove.element),
  };
}
