import type { Profile } from "../../client/types";
import { createSettingsGroup } from "../../components/SettingsGroup";
import { createIconRow } from "./IconRow";
import { createScreenBody, type SettingsScreen } from "./types";

export type AgentDetailScreen = SettingsScreen & {
  refresh: () => void;
};

export function createAgentDetailScreen(agent: Profile, onError: (e: unknown) => void): AgentDetailScreen {
  const icon = createIconRow(agent.id, onError);
  const body = createScreenBody(createSettingsGroup({ rows: [icon.row] }).element);
  body.append(icon.picker);
  return {
    title: agent.name,
    element: body,
    refresh: icon.refresh,
  };
}
