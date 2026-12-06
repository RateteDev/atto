import { createAvatar } from "../../client/profiles";
import type { Profile } from "../../client/types";
import { createSettingsGroup } from "../../components/SettingsGroup";
import { createSettingsRow } from "../../components/SettingsRow";
import { createScreenBody, type SettingsScreen } from "./types";

export type AgentsScreen = SettingsScreen & {
  setList: (agents: readonly Profile[]) => void;
};

export function createAgentsScreen(callbacks: { openRegister: () => void; open: (id: string) => void }): AgentsScreen {
  const add = createSettingsGroup({
    rows: [createSettingsRow({ kind: "navigate", label: "エージェントを登録" }, callbacks.openRegister).element],
  });
  const registered = createSettingsGroup({ title: "登録済みのエージェント" });
  return {
    title: "エージェント",
    element: createScreenBody(add.element, registered.element),
    setList(agents) {
      registered.setRows(
        agents.map((agent) => {
          const row = createSettingsRow({ kind: "navigate", label: agent.name }, () => callbacks.open(agent.id)).element;
          row.classList.add("settings-avatar-row");
          row.prepend(createAvatar(agent.id));
          return row;
        }),
      );
      registered.setNote(agents.length === 0 ? "登録したエージェントはいません。" : "");
    },
  };
}
