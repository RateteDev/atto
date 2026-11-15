import "./ConfirmDialog.css";

export type ConfirmRequest = {
  title: string;
  message: string;
  /** 実行のボタンの文言。 */
  action: string;
  /** 取り消せない操作として赤く示す。既定はtrueで、開くだけの操作などはfalseにする。 */
  danger?: boolean;
  /** チェックボックスの文言。無ければ出さない。チェックを付けて実行すると、onConfirmにtrueで渡る。 */
  remember?: string;
  onConfirm: (remembered: boolean) => void;
};

export type ConfirmDialog = {
  element: HTMLDialogElement;
  open: (request: ConfirmRequest) => void;
  close: () => void;
  isOpen: () => boolean;
};

/**
 * 取り消せない操作の確認。ChatGPTのAndroidアプリの削除の確認に合わせ、見出し・説明・キャンセル・赤い実行のボタンを並べる。
 * 外側を押すか戻る操作で、実行せずに閉じる。
 */
export function createConfirmDialog(
  onVisibilityChange: () => void,
): ConfirmDialog {
  const dialog = document.createElement("dialog");
  dialog.className = "confirm-dialog";
  // 開いたときにキャンセルへ焦点が移り、枠が出るのを避ける。
  dialog.tabIndex = -1;
  dialog.autofocus = true;
  const body = document.createElement("div");
  body.className = "confirm-dialog-body";
  const title = document.createElement("h2");
  title.className = "confirm-dialog-title";
  title.id = "confirm-dialog-title";
  const message = document.createElement("p");
  message.className = "confirm-dialog-message";
  const remember = document.createElement("label");
  remember.className = "confirm-dialog-remember";
  const rememberCheckbox = document.createElement("input");
  rememberCheckbox.type = "checkbox";
  const rememberLabel = document.createElement("span");
  remember.append(rememberCheckbox, rememberLabel);
  const actions = document.createElement("div");
  actions.className = "confirm-dialog-actions";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "confirm-dialog-cancel pressable";
  cancel.textContent = "キャンセル";
  const confirm = document.createElement("button");
  confirm.type = "button";
  confirm.className = "confirm-dialog-confirm pressable";
  actions.append(cancel, confirm);
  body.append(title, message, remember, actions);
  dialog.append(body);
  dialog.setAttribute("aria-labelledby", title.id);

  let pending: ConfirmRequest | null = null;

  cancel.addEventListener("click", () => dialog.close());
  confirm.addEventListener("click", () => {
    const request = pending;
    const remembered = rememberCheckbox.checked;
    dialog.close();
    request?.onConfirm(remembered);
  });
  // 本体は余白ごと内側の要素が覆うため、dialog自体に届く押下は外側の幕である。
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener("close", () => {
    pending = null;
    onVisibilityChange();
  });

  return {
    element: dialog,
    open(request) {
      pending = request;
      title.textContent = request.title;
      message.textContent = request.message;
      confirm.textContent = request.action;
      confirm.dataset.danger = String(request.danger !== false);
      remember.hidden = request.remember === undefined;
      rememberCheckbox.checked = false;
      rememberLabel.textContent = request.remember ?? "";
      if (!dialog.open) dialog.showModal();
      onVisibilityChange();
    },
    close: () => dialog.close(),
    isOpen: () => dialog.open,
  };
}
