import { dateText } from "../../client/format";
import type { ApiKey } from "../../client/types";
import { createSettingsGroup } from "../../components/SettingsGroup";
import { createSettingsRow } from "../../components/SettingsRow";
import { createScreenBody, STALE_NOTE, type SettingsScreen } from "./types";

export type AgentsScreen = SettingsScreen & {
  setList: (list: readonly ApiKey[]) => void;
};

/** エージェントの画面。上にAPIキーの発行を、下に発行済みのキーをエージェントの名前で並べる。 */
export function createAgentsScreen(callbacks: { openIssue: () => void; open: (id: string) => void }): AgentsScreen {
  const add = createSettingsGroup({
    rows: [createSettingsRow({ kind: "navigate", label: "APIキーを発行" }, callbacks.openIssue).element],
  });
  const issued = createSettingsGroup({ title: "発行済みのAPIキー" });
  issued.setNote("読み込んでいます…");
  return {
    title: "エージェント",
    element: createScreenBody(add.element, issued.element),
    setList(list) {
      issued.setRows(
        list.map(
          (k) =>
            createSettingsRow(
              // 補助は1行に収まる長さにする。使われていないキーは日付の代わりにそのことを示し、日付は押した先のページで示す。
              { kind: "navigate", label: k.name, description: k.stale ? STALE_NOTE : `最終利用 ${dateText(k.last_used_at)}` },
              () => callbacks.open(k.id),
            ).element,
        ),
      );
      issued.setNote(list.length === 0 ? "発行したAPIキーはありません。" : "");
    },
  };
}
