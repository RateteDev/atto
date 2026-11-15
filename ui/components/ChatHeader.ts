import type { ThreadState } from "../client/types";
import { createConversationMenu } from "./ConversationMenu";
import { createIconButton } from "./IconButton";
import "./ChatHeader.css";

export type ChatHeaderView = "dashboard" | "list" | "new" | "thread";

export type ChatHeader = {
  element: HTMLElement;
  setView: (view: ChatHeaderView) => void;
  setState: (state: ThreadState) => void;
  /** 承認を待っているログインの要求があることを、サイドバーを開く前から示す。通知はサイドバーから開く。 */
  setPending: (pending: boolean) => void;
};

/**
 * 画面の上に浮かぶボタンだけの見出し。高さを取らず、中身は画面の上端から描いてボタンの下を通す。
 * 左にサイドバーを開くボタン、右にスレッドの操作を置き、間には何も書かない。新しいスレッドは一覧の右下の＋から立てる。
 * ダッシュボードと一覧では、右にスレッドの操作の代わりに検索を置き、一覧には絞り込みも置く。
 */
export function createChatHeader(options: {
  onOpenSidebar: () => void;
  onCopyLink: (item: HTMLElement) => Promise<void>;
  onSetState: (state: ThreadState) => void;
  onSearch: () => void;
  onFilter: () => void;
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
  const filter = createIconButton("filter", "スレッドを絞り込む", "header-button");
  filter.addEventListener("click", options.onFilter);

  return {
    element: header,
    setView(view) {
      header.dataset.view = view;
      header.replaceChildren(
        menu,
        ...(view === "new" ? [] : view === "thread" ? [more, conversationMenu.element] : [actions]),
      );
      actions.replaceChildren(...(view === "list" ? [filter] : []), search);
    },
    setState: conversationMenu.setState,
    setPending(pending) {
      dot.hidden = !pending;
    },
  };
}
