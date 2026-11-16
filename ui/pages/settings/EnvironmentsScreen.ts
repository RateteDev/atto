import { dateText } from "../../client/format";
import type { Environment } from "../../client/types";
import type { ConfirmRequest } from "../../components/ConfirmDialog";
import { createSettingsGroup } from "../../components/SettingsGroup";
import { createSettingsInfoRow, createSettingsRow } from "../../components/SettingsRow";
import { createScreenBody, KIND_LABEL, STALE_NOTE, type SettingsScreen } from "./types";

/** ログインしている環境（接続済みのエージェントか、ログイン中のブラウザ）1つのページ。外す操作はここにだけ置き、一覧の行を押しただけでは外れないようにする。 */
export function createEnvironmentDetailScreen(
  entry: Environment,
  callbacks: {
    /** エージェントとAPIキーは参加者として名前とアイコンを持つ。ブラウザは所有者として書くので持たない。 */
    openParticipant: (() => void) | null;
    confirm: (request: ConfirmRequest) => void;
    onRemove: () => void;
  },
): SettingsScreen {
  const info = createSettingsGroup({
    rows: [
      createSettingsInfoRow({ label: "種類", value: KIND_LABEL[entry.kind] }).element,
      createSettingsInfoRow({ label: "登録", value: dateText(entry.created_at) }).element,
      createSettingsInfoRow({ label: "最終利用", value: dateText(entry.last_used_at) }).element,
    ],
    note: entry.stale ? `${STALE_NOTE}。使わないなら外してください。` : "",
  });
  const { openParticipant } = callbacks;
  const participant = createSettingsGroup({
    rows: openParticipant ? [createSettingsRow({ kind: "navigate", label: "名前とアイコン" }, openParticipant).element] : [],
  });
  const remove = createSettingsGroup({
    rows: [
      createSettingsRow({ kind: "danger", label: "ログインを外す" }, () =>
        callbacks.confirm({
          title: `「${entry.name}」のログインを外す`,
          message: "この環境はもう書き込めなくなります。もう一度使うときは、ログインし直してください。",
          action: "外す",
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
