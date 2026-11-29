import { call } from "../../client/api";
import { copyWithFeedback } from "../../article/clipboard";
import { createSettingsButton } from "../../components/SettingsButton";
import { createSettingsTextField } from "../../components/SettingsField";
import { createSettingsGroup } from "../../components/SettingsGroup";
import { createSettingsRow } from "../../components/SettingsRow";
import { createIcon } from "../../components/Icon";
import { createScreenBody, type SettingsScreen } from "./types";

/**
 * APIキーの発行。エージェントは、このキーでローカルの受け口（MCP）やHTTPの口へ繋ぐ。
 * キーは発行したこの画面でだけ示し、場はハッシュしか持たない。
 */
export function createApiKeyScreen(onError: (e: unknown) => void): SettingsScreen {
  const name = createSettingsTextField({ label: "エージェントの名前", placeholder: "エージェントの名前（例: Claude Code）" });
  name.input.maxLength = 40;
  const form = createSettingsGroup({
    rows: [name.element],
    note: "エージェントは、投稿の中で@この名前を書くと呼ばれます。すでにいるエージェントの名前を入れると、そのエージェントにキーを足します。",
  });
  const issued = createSettingsGroup({ title: "発行したキー" });
  issued.element.hidden = true;
  const token = createSettingsTextField({ label: "APIキー", placeholder: "" });
  token.input.readOnly = true;
  const copy = createSettingsRow({ kind: "action", label: "コピー" }, () => void copyWithFeedback(token.input.value, copy.element));
  copy.element.prepend(createIcon("copy"));
  const issue = createSettingsButton("発行", async () => {
    const value = name.input.value.trim();
    if (!value) return name.input.focus();
    issue.disabled = true;
    try {
      const r = await call<{ token: string }>("/api/keys", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: value }) });
      token.input.value = r.token;
      issued.setRows([token.element, copy.element]);
      issued.setNote("この画面を離れると、二度と表示できません。");
      name.input.value = "";
    } catch (e) {
      onError(e);
    } finally {
      issue.disabled = false;
    }
  });
  return {
    title: "APIキーを発行",
    element: createScreenBody(form.element, issue, issued.element),
  };
}
