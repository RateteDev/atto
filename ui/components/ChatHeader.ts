import type { LoginRequest, ThreadState } from "../client/types";
import { createConversationMenu } from "./ConversationMenu";
import { createIconButton } from "./IconButton";
import type { NotificationButton } from "./NotificationButton";
import "./ChatHeader.css";

export type ChatHeaderView = "dashboard" | "list" | "new" | "thread";

export type ChatHeader = {
  element: HTMLElement;
  setView: (view: ChatHeaderView) => void;
  setTitle: (title: string) => void;
  setState: (state: ThreadState) => void;
  /** 承認を待っているログインの要求があることを、サイドバーを開く前から示す。 */
  setPending: (pending: boolean) => void;
  setRequests: (requests: readonly LoginRequest[]) => void;
};

/**
 * Meplyの見出しと同じく、左にサイドバーを開くボタン、右にスレッドの操作を置く。新しいスレッドの入口はサイドバーにだけ置く。
 * Meplyは中央に環境の選択を置くが、Itoguchiには環境の選択が無いので、画面やスレッドの題を置く。
 * ダッシュボードと一覧では、右にスレッドの操作の代わりに検索を置き、ダッシュボードには通知も置く。
 */
export function createChatHeader(options: {
  onOpenSidebar: () => void;
  onCopyLink: (item: HTMLElement) => Promise<void>;
  onSetState: (state: ThreadState) => void;
  onSearch: () => void;
  /** 所有者のアプリでないときは、承認できないので通知を置かない。 */
  notifications: NotificationButton | null;
}): ChatHeader {
  const header = document.createElement("header");
  header.className = "chat-header";
  const menu = createIconButton("menu", "サイドバーを開く", "header-button");
  menu.setAttribute("aria-haspopup", "dialog");
  menu.addEventListener("click", options.onOpenSidebar);
  const dot = document.createElement("span");
  dot.className = "header-button-dot";
  dot.hidden = true;
  menu.append(dot);

  const title = document.createElement("h1");
  title.className = "chat-header-title";

  const more = createIconButton(
    "moreVertical",
    "スレッドの操作を開く",
    "header-button",
  );
  const conversationMenu = createConversationMenu(more, {
    onCopyLink: options.onCopyLink,
    onSetState: options.onSetState,
  });

  const search = createIconButton("search", "検索を開く", "header-button");
  search.addEventListener("click", options.onSearch);
  const actions = document.createElement("div");
  actions.className = "chat-header-actions";
  const { notifications } = options;

  return {
    element: header,
    setView(view) {
      header.dataset.view = view;
      header.replaceChildren(
        menu,
        ...(view === "new" ? [] : view === "thread" ? [title, more, conversationMenu.element] : [title, actions]),
      );
      actions.replaceChildren(search, ...(view === "dashboard" && notifications ? [notifications.element] : []));
    },
    setTitle(text) {
      title.textContent = text;
      conversationMenu.setTitle(text);
    },
    setState: conversationMenu.setState,
    setPending(pending) {
      dot.hidden = !pending;
    },
    setRequests(requests) {
      notifications?.setCount(requests.filter((r) => !r.approved).length);
    },
  };
}
