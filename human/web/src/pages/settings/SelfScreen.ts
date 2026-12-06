import { MAX_NAME_LENGTH } from "@atto/shared/profile";
import { call } from "../../client/api";
import type { Profile } from "../../client/types";
import { createSettingsButton } from "../../components/SettingsButton";
import { createSettingsTextField } from "../../components/SettingsField";
import { createSettingsGroup } from "../../components/SettingsGroup";
import { createIconRow } from "./IconRow";
import { createScreenBody, type SettingsScreen } from "./types";

export type SelfScreen = SettingsScreen & {
  /** 名前やアイコンが変わったら、示し直す。 */
  setProfile: (profile: Profile) => void;
};

export function createSelfScreen(initial: Profile, onError: (e: unknown) => void): SelfScreen {
  let profile = initial;
  const iconRow = createIconRow(profile.id, onError);
  const icon = createSettingsGroup({ rows: [iconRow.row] });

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
  const body = createScreenBody(icon.element, nameGroup.element, save);
  body.append(iconRow.picker);
  return {
    title: profile.name,
    element: body,
    setProfile(next) {
      const edited = name.input.value !== profile.name;
      profile = next;
      if (!edited) name.input.value = next.name;
      iconRow.refresh();
    },
  };
}
