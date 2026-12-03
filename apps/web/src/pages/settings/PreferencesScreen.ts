import { MAX_PREFERENCES_LENGTH } from "@itoguchi/shared/profile";
import { call } from "../../client/api";
import type { Profile } from "../../client/types";
import { createSettingsButton } from "../../components/SettingsButton";
import { createSettingsTextArea } from "../../components/SettingsField";
import { createSettingsGroup } from "../../components/SettingsGroup";
import { createScreenBody, type SettingsScreen } from "./types";

const DELIVERY = "次のセッションから反映します。";
const LIMIT_NOTE = `${MAX_PREFERENCES_LENGTH}字まで。${DELIVERY}`;

export type PreferencesScreen = SettingsScreen & {
  setProfile: (profile: Profile) => void;
};

export function createPreferencesScreen(initial: Profile, onError: (e: unknown) => void): PreferencesScreen {
  let saved = initial.preferences!;
  const field = createSettingsTextArea({ label: "エージェントへの希望", placeholder: "例: 返信は短くまとめる" });
  field.input.maxLength = MAX_PREFERENCES_LENGTH;
  field.input.value = saved;
  const group = createSettingsGroup({ rows: [field.element], note: LIMIT_NOTE });
  field.input.addEventListener("input", () => group.setNote(LIMIT_NOTE));
  const save = createSettingsButton("保存", async () => {
    const value = field.input.value.trim();
    save.disabled = true;
    try {
      await call("/api/me", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ preferences: value }) });
      saved = value;
      group.setNote(`保存しました。${DELIVERY}`);
    } catch (e) {
      onError(e);
    } finally {
      save.disabled = false;
    }
  });
  return {
    title: "エージェントへの希望",
    element: createScreenBody(group.element, save),
    setProfile(next) {
      const edited = field.input.value.trim() !== saved;
      saved = next.preferences!;
      if (!edited) field.input.value = saved;
    },
  };
}
