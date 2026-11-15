import { relativeTime } from "../../client/format";
import type { LoginRequest } from "../../client/types";
import { createSettingsButton } from "../../components/SettingsButton";
import { createSettingsGroup } from "../../components/SettingsGroup";
import { createSettingsInfoRow, createSettingsRow } from "../../components/SettingsRow";
import { createScreenBody, KIND_LABEL, type SettingsScreen } from "./types";

export type RequestScreen = SettingsScreen & {
  /** 承認して出たコード。届いたら承認のボタンに替えて示す。 */
  setCode: (code: string) => void;
};

/** ログインの要求1つのページ。承認するとコードが出て、要求した側がそのコードを入れるとログインできる。 */
export function createRequestScreen(
  request: LoginRequest,
  code: string | undefined,
  callbacks: {
    onApprove: () => void;
    onReject: () => void;
  },
): RequestScreen {
  const info = createSettingsGroup({
    rows: [
      createSettingsInfoRow({ label: "種類", value: KIND_LABEL[request.kind] }).element,
      createSettingsInfoRow({ label: "要求", value: relativeTime(request.created_at) }).element,
    ],
  });
  const approve = createSettingsButton("承認", () => {
    approve.disabled = true;
    callbacks.onApprove();
  });
  const reject = createSettingsGroup({
    rows: [createSettingsRow({ kind: "danger", label: "断る" }, callbacks.onReject).element],
  });
  const shown = document.createElement("p");
  shown.className = "settings-code";
  const codeGroup = createSettingsGroup({ title: "コード" });
  const body = createScreenBody(info.element, approve, reject.element);
  function showCode(value: string): void {
    shown.textContent = value;
    codeGroup.setRows([shown]);
    codeGroup.setNote("要求した画面にこのコードを入れると、ログインが済みます。");
    approve.replaceWith(codeGroup.element);
    reject.element.hidden = true;
  }
  if (code) showCode(code);
  else if (request.approved) {
    approve.disabled = true;
    info.setNote("承認済みです。コードはこの端末で承認したときにだけ表示されます。");
  }
  return {
    title: request.name,
    element: body,
    setCode: showCode,
  };
}
