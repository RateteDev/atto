import type { IconName } from "./Icon";
import { createIconButton } from "./IconButton";
import "./PageHeader.css";

export type PageHeader = {
  element: HTMLElement;
  setTitle: (title: string) => void;
  /** 右上の操作を出す。null で隠す。開くものによって操作の有無が変わる画面のためにある。 */
  setAction: (onClick: (() => void) | null) => void;
};

/**
 * 重ねて開くページの見出し。戻るボタンを左に、題を中央に置き、長い題は省略して示す。
 * action を渡すと右上にボタンを置く。渡さなくても右に同じ幅を空け、題を中央に保つ。
 */
export function createPageHeader(
  title: string,
  onBack: () => void,
  action?: { icon: IconName; label: string },
): PageHeader {
  const header = document.createElement("header");
  header.className = "page-header";
  const back = createIconButton("back", "戻る", "page-header-button");
  back.addEventListener("click", onBack);
  const heading = document.createElement("h1");
  heading.className = "page-header-title";
  heading.textContent = title;
  header.append(back, heading);
  let onAction: (() => void) | null = null;
  const button = action ? createIconButton(action.icon, action.label, "page-header-button") : null;
  if (button) {
    button.hidden = true;
    button.addEventListener("click", () => onAction?.());
    header.append(button);
  }
  return {
    element: header,
    setTitle(next) {
      heading.textContent = next;
    },
    setAction(next) {
      if (!button) throw new Error("This page header has no action");
      onAction = next;
      button.hidden = next === null;
    },
  };
}
