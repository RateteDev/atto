import { MAX_NAME_LENGTH } from "@atto/shared/profile";
import { postJson } from "../../client/api";
import type { Profile } from "../../client/types";
import { createSettingsButton } from "../../components/SettingsButton";
import { createSettingsTextField } from "../../components/SettingsField";
import { createSettingsGroup } from "../../components/SettingsGroup";
import { createScreenBody, type SettingsScreen } from "./types";

export function createAgentRegisterScreen(callbacks: { onError: (e: unknown) => void; onRegistered: (id: string) => void }): SettingsScreen {
  const name = createSettingsTextField({ label: "名前", placeholder: "名前" });
  name.input.maxLength = MAX_NAME_LENGTH;
  const form = createSettingsGroup({
    rows: [name.element],
    note: "@名前で呼ぶときに使います。\n名前を決められるのは登録のときだけです。",
  });
  const register = createSettingsButton("登録", async () => {
    const value = name.input.value.trim();
    if (!value) return name.input.focus();
    register.disabled = true;
    try {
      const agent = await postJson<Profile & { created: boolean }>("/api/participants", { name: value });
      if (!agent.created) throw new Error(`「${agent.name}」は登録済みです。`);
      callbacks.onRegistered(agent.id);
    } catch (e) {
      callbacks.onError(e);
    } finally {
      register.disabled = false;
    }
  });
  return {
    title: "エージェントを登録",
    element: createScreenBody(form.element, register),
  };
}
