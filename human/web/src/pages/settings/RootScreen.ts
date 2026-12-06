import { call } from "../../client/api";
import type { Profile } from "../../client/types";
import { createSettingsSelectField } from "../../components/SettingsField";
import { createSettingsGroup } from "../../components/SettingsGroup";
import { createSettingsInfoRow, createSettingsRow, type SettingsRow } from "../../components/SettingsRow";
import { createScreenBody, type SettingsScreen } from "./types";

export type RootScreen = SettingsScreen & {
  setProfile: (profile: Profile) => void;
};

/** 設定の一覧。グループに行を並べ、押すと下位ページへ進む。 */
export function createRootScreen(initial: Profile, callbacks: { openSelf: () => void; openAgents: () => void; openApiKeys: () => void; openPreferences: () => void; onError: (e: unknown) => void }): RootScreen {
  let profile = initial;
  const row = (icon: Parameters<typeof createSettingsRow>[0]["icon"], label: string, onSelect: () => void): SettingsRow =>
    createSettingsRow({ kind: "navigate", icon, label }, onSelect);
  const self = row("user", "自分", callbacks.openSelf);
  const zone = createSettingsSelectField({ label: "タイムゾーン", options: [...new Set([initial.time_zone!, "UTC", ...Intl.supportedValuesOf("timeZone")])] });
  zone.input.addEventListener("change", async () => {
    try {
      await call("/api/me", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ time_zone: zone.input.value }) });
    } catch (e) {
      zone.input.value = profile.time_zone!;
      callbacks.onError(e);
    }
  });
  const groups = [
    createSettingsGroup({
      rows: [
        self.element,
        row("robot", "エージェント", callbacks.openAgents).element,
        row("key", "APIキー", callbacks.openApiKeys).element,
        row("clipboard", "エージェントへの希望", callbacks.openPreferences).element,
      ],
    }),
    createSettingsGroup({ title: "タイムゾーン", rows: [zone.element] }),
    createSettingsGroup({ rows: [createSettingsInfoRow({ label: "バージョン", value: __VERSION__ }).element] }),
  ];
  return {
    title: "設定",
    element: createScreenBody(...groups.map((group) => group.element)),
    setProfile(next) {
      profile = next;
      self.setValue(next.name);
      zone.input.value = next.time_zone!;
    },
  };
}
