import { createSettingsGroup } from "../../components/SettingsGroup";
import { createSettingsInfoRow, createSettingsRow, type SettingsRow } from "../../components/SettingsRow";
import { createScreenBody, type SettingsScreen } from "./types";

export type RootScreen = SettingsScreen & {
  setSelfName: (name: string) => void;
};

/** 設定の一覧。Meplyの設定と同じく、グループに行を並べ、押すと下位ページへ進む。 */
export function createRootScreen(callbacks: { openSelf: () => void; openAgents: () => void; logout: () => void }): RootScreen {
  const row = (icon: Parameters<typeof createSettingsRow>[0]["icon"], label: string, onSelect: () => void): SettingsRow =>
    createSettingsRow({ kind: "navigate", icon, label }, onSelect);
  const self = row("user", "自分", callbacks.openSelf);
  const groups = [
    createSettingsGroup({ rows: [self.element, row("robot", "エージェント", callbacks.openAgents).element] }),
    createSettingsGroup({
      rows: [createSettingsRow({ kind: "danger", icon: "logout", label: "ログアウト" }, callbacks.logout).element],
    }),
    createSettingsGroup({ rows: [createSettingsInfoRow({ label: "バージョン", value: __VERSION__ }).element] }),
  ];
  return {
    title: "設定",
    element: createScreenBody(...groups.map((group) => group.element)),
    setSelfName: self.setValue,
  };
}
