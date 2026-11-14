import { relativeTime } from "../client/format";
import type { LoginRequest } from "../client/types";
import { createIcon } from "../components/Icon";
import { createPageHeader } from "../components/PageHeader";
import "./NotificationsPage.css";

export type NotificationsPage = {
  element: HTMLElement;
  setRequests: (requests: readonly LoginRequest[]) => void;
};

/**
 * 所有者への知らせを並べる画面。OSの通知を持たないので、いまはログインの承認待ちだけを並べ、選ぶとその要求の承認の画面を開く。
 */
export function createNotificationsPage(callbacks: {
  onBack: () => void;
  onOpenRequest: (id: string) => void;
}): NotificationsPage {
  const page = document.createElement("section");
  page.className = "notifications-page";
  page.setAttribute("aria-label", "通知");
  const header = createPageHeader("通知", callbacks.onBack);
  const scroll = document.createElement("div");
  scroll.className = "notifications-page-scroll";
  page.append(header.element, scroll);

  function empty(): HTMLElement {
    const box = document.createElement("div");
    box.className = "notifications-empty";
    const mark = document.createElement("span");
    mark.className = "notifications-empty-icon";
    mark.append(createIcon("bell"));
    const text = document.createElement("p");
    text.textContent = "新しい通知はありません";
    box.append(mark, text);
    return box;
  }

  function item(request: LoginRequest): HTMLElement {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "notification-item";
    const mark = document.createElement("span");
    mark.className = "notification-item-icon";
    // 求めているのがエージェントかブラウザかは、文字でなくアイコンで示す。
    mark.append(createIcon(request.kind === "agent" ? "robot" : "desktop"));
    mark.setAttribute("aria-label", request.kind === "agent" ? "エージェント" : "ブラウザ");
    const text = document.createElement("span");
    text.className = "notification-item-text";
    const label = document.createElement("span");
    label.className = "notification-item-label";
    label.textContent = "ログインの承認待ち";
    const detail = document.createElement("span");
    detail.className = "notification-item-detail";
    const name = document.createElement("span");
    name.className = "notification-item-name";
    name.textContent = request.name;
    const time = document.createElement("span");
    time.className = "notification-item-time";
    time.textContent = relativeTime(request.created_at);
    detail.append(name, time);
    text.append(label, detail);
    row.append(mark, text, createIcon("next"));
    row.addEventListener("click", () => callbacks.onOpenRequest(request.id));
    return row;
  }

  return {
    element: page,
    setRequests(requests) {
      const pending = requests.filter((r) => !r.approved);
      if (pending.length === 0) {
        scroll.replaceChildren(empty());
        return;
      }
      const card = document.createElement("div");
      card.className = "notifications-card";
      card.append(...pending.map(item));
      scroll.replaceChildren(card);
    },
  };
}
