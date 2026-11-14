import { relativeTime } from "../client/format";
import type { LoginRequest } from "../client/types";
import { createIcon } from "./Icon";
import { createIconButton } from "./IconButton";
import { createPopupMenu } from "./PopupMenu";
import "./NotificationMenu.css";

export type NotificationMenu = {
  /** 見出しの右上に置く通知のボタン。知らせがあれば件数を添える。 */
  button: HTMLButtonElement;
  element: HTMLElement;
  setRequests: (requests: readonly LoginRequest[]) => void;
};

const KIND_LABEL: Record<LoginRequest["kind"], string> = { agent: "エージェント", browser: "ブラウザ" };

/**
 * 所有者への知らせ。OSの通知を持たないので、いまはログインの承認待ちだけを並べ、選ぶとその要求の承認の画面を開く。
 */
export function createNotificationMenu(onOpenRequest: (id: string) => void): NotificationMenu {
  const button = createIconButton("bell", "通知を開く", "header-button");
  const badge = document.createElement("span");
  badge.className = "notification-badge";
  badge.hidden = true;
  button.append(badge);
  const popup = createPopupMenu(button, { label: "通知", role: "dialog", placement: "below-end" });
  popup.element.classList.add("notification-menu");
  const title = document.createElement("h2");
  title.className = "notification-menu-title";
  title.textContent = "通知";
  const list = document.createElement("div");
  list.className = "notification-menu-list";
  popup.element.append(title, list);

  return {
    button,
    element: popup.element,
    setRequests(requests) {
      const pending = requests.filter((r) => !r.approved);
      badge.hidden = pending.length === 0;
      badge.textContent = String(pending.length);
      button.setAttribute("aria-label", pending.length > 0 ? `通知を開く（${pending.length}件）` : "通知を開く");
      if (pending.length === 0) {
        const empty = document.createElement("p");
        empty.className = "notification-menu-empty";
        empty.textContent = "新しい通知はありません。";
        list.replaceChildren(empty);
        return;
      }
      list.replaceChildren(
        ...pending.map((request) => {
          const item = document.createElement("button");
          item.type = "button";
          item.className = "notification-item";
          const face = document.createElement("span");
          face.className = "notification-item-icon";
          face.append(createIcon("key"));
          const text = document.createElement("span");
          text.className = "notification-item-text";
          const label = document.createElement("span");
          label.className = "notification-item-label";
          label.textContent = `${request.name} がログインの承認を待っています`;
          const detail = document.createElement("span");
          detail.className = "notification-item-detail";
          detail.textContent = `${KIND_LABEL[request.kind]} · ${relativeTime(request.created_at)}`;
          text.append(label, detail);
          item.append(face, text, createIcon("next"));
          item.addEventListener("click", () => {
            popup.close();
            onOpenRequest(request.id);
          });
          return item;
        }),
      );
    },
  };
}
