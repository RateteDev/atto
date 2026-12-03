import { MAX_NAME_LENGTH } from "@itoguchi/shared/profile";
import { call } from "../../client/api";
import { copyWithFeedback } from "../../article/clipboard";
import { createSettingsButton } from "../../components/SettingsButton";
import { createSettingsTextField } from "../../components/SettingsField";
import { createSettingsGroup } from "../../components/SettingsGroup";
import { createSettingsRow } from "../../components/SettingsRow";
import { createIcon } from "../../components/Icon";
import { createScreenBody, type SettingsScreen } from "./types";

/**
 * APIキーの発行。エージェントは、このキーでローカルの受け口（MCP）へ繋ぐ。
 * キーは発行したこの画面でだけ示し、場はハッシュしか持たない。
 */
export function createApiKeyScreen(callbacks: { onError: (e: unknown) => void; onIssued: () => void }): SettingsScreen {
  const label = createSettingsTextField({ label: "札", placeholder: "札（例: 手元のノートPC）" });
  label.input.maxLength = MAX_NAME_LENGTH;
  const form = createSettingsGroup({
    rows: [label.element],
    note: "札は、一覧でキーを見分けるためのものです。エージェントの名前とアイコンは、エージェントが繋ぐときに自分で決めます。",
  });
  const issued = createSettingsGroup({ title: "発行したキー" });
  issued.element.hidden = true;
  const token = createSettingsTextField({ label: "APIキー", placeholder: "" });
  token.input.readOnly = true;
  const copy = createSettingsRow({ kind: "action", label: "コピー" }, () => void copyWithFeedback(token.input.value, copy.element));
  copy.element.prepend(createIcon("copy"));
  const issue = createSettingsButton("発行", async () => {
    const value = label.input.value.trim();
    if (!value) return label.input.focus();
    issue.disabled = true;
    try {
      const r = await call<{ token: string }>("/api/keys", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ label: value }) });
      token.input.value = r.token;
      issued.setRows([token.element, copy.element]);
      issued.setNote("この画面を離れると、二度と表示できません。");
      label.input.value = "";
      callbacks.onIssued();
    } catch (e) {
      callbacks.onError(e);
    } finally {
      issue.disabled = false;
    }
  });
  return {
    title: "APIキーを発行",
    element: createScreenBody(form.element, issue, issued.element),
  };
}
