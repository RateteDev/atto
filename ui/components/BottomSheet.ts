import "./BottomSheet.css";

/** 下へこれだけ引いて離すと閉じる。 */
const DRAG_CLOSE_PX = 80;
/** 閉じるアニメーションがtransitionendを出さなかったときに、閉じ終えたとみなすまでの時間。 */
const CLOSE_FALLBACK_MILLISECONDS = 350;

const openSheets = new Set<BottomSheet>();

export type BottomSheet = {
  element: HTMLDialogElement;
  /** 題と中身を差し替えて開く。題は何についての操作かを示す。 */
  open: (title: string, items: readonly HTMLElement[]) => void;
  close: () => void;
  isOpen: () => boolean;
};

export const hasOpenSheet = () => openSheets.size > 0;

/** 開いているシートを閉じる。閉じたものが無ければfalse。 */
export function closeOpenSheets(): boolean {
  if (openSheets.size === 0) return false;
  for (const sheet of [...openSheets]) sheet.close();
  return true;
}

/**
 * 画面の下から上がってくるメニュー。指が届きやすい下端に操作を並べ、幕を押すか、下へ払うか、戻る操作で閉じる。
 * 要素の脇に浮かぶメニューは、指で隠れたり画面の端で位置がずれたりするので使わない。
 */
export function createBottomSheet(label: string): BottomSheet {
  const dialog = document.createElement("dialog");
  dialog.className = "bottom-sheet";
  dialog.setAttribute("aria-label", label);
  const panel = document.createElement("div");
  panel.className = "bottom-sheet-panel";
  const handle = document.createElement("div");
  handle.className = "bottom-sheet-handle";
  handle.setAttribute("aria-hidden", "true");
  const title = document.createElement("h2");
  title.className = "bottom-sheet-title";
  const body = document.createElement("div");
  body.className = "bottom-sheet-body";
  body.setAttribute("role", "menu");
  panel.append(handle, title, body);
  dialog.append(panel);

  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  const finish = () => {
    clearTimeout(closeTimer);
    closeTimer = undefined;
    delete dialog.dataset.closing;
    panel.style.removeProperty("translate");
    if (dialog.open) dialog.close();
  };

  const sheet: BottomSheet = {
    element: dialog,
    open(text, items) {
      if (closeTimer) finish();
      title.textContent = text;
      title.hidden = text === "";
      body.replaceChildren(...items);
      dialog.showModal();
      openSheets.add(sheet);
    },
    close() {
      if (!dialog.open || dialog.dataset.closing) return;
      openSheets.delete(sheet);
      dialog.dataset.closing = "true";
      panel.addEventListener("transitionend", finish, { once: true });
      closeTimer = setTimeout(finish, CLOSE_FALLBACK_MILLISECONDS);
    },
    isOpen: () => dialog.open && !dialog.dataset.closing,
  };

  // 幕（パネルの外）を押したら閉じる。
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) sheet.close();
  });
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    sheet.close();
  });
  dialog.addEventListener("close", () => openSheets.delete(sheet));

  // 取っ手と題のあたりを下へ引くと、指に合わせて下がり、離した位置で閉じるかを決める。
  let start: number | null = null;
  let offset = 0;
  panel.addEventListener("pointerdown", (event) => {
    if (event.target instanceof Element && event.target.closest(".bottom-sheet-body")) return;
    start = event.clientY;
    offset = 0;
    panel.setPointerCapture(event.pointerId);
    dialog.dataset.dragging = "true";
  });
  panel.addEventListener("pointermove", (event) => {
    if (start === null) return;
    offset = Math.max(0, event.clientY - start);
    panel.style.translate = `0 ${offset}px`;
  });
  const release = () => {
    if (start === null) return;
    start = null;
    delete dialog.dataset.dragging;
    if (offset > DRAG_CLOSE_PX) sheet.close();
    else panel.style.removeProperty("translate");
  };
  panel.addEventListener("pointerup", release);
  panel.addEventListener("pointercancel", release);
  return sheet;
}
