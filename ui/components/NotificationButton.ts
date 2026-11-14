import { createIconButton } from "./IconButton";
import "./NotificationButton.css";

export type NotificationButton = {
  element: HTMLButtonElement;
  /** 所有者の対応を待っている知らせの数。0なら件数を添えない。 */
  setCount: (count: number) => void;
};

/** 見出しの右上に置く通知のボタン。押すと通知の画面を開く。 */
export function createNotificationButton(onOpen: () => void): NotificationButton {
  const button = createIconButton("bell", "通知を開く", "header-button");
  const badge = document.createElement("span");
  badge.className = "notification-badge";
  badge.hidden = true;
  button.append(badge);
  button.addEventListener("click", onOpen);
  return {
    element: button,
    setCount(count) {
      badge.hidden = count === 0;
      badge.textContent = String(count);
      button.setAttribute("aria-label", count > 0 ? `通知を開く（${count}件）` : "通知を開く");
    },
  };
}
