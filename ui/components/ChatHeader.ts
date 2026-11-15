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
 * ダッシュボードでは、右にスレッドの操作の代わりに検索を置く。一覧は検索の欄と絞り込みを中に持つので、右には何も置かない。
 */
export function createChatHeader(options: {
  onOpenSidebar: () => void;
  onCopyLink: (item: HTMLElement) => Promise<void>;
  onSetState: (state: ThreadState) => void;
  onSearch: () => void;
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

  return {
    element: header,
    setView(view) {
      header.dataset.view = view;
      header.replaceChildren(
        menu,
        ...(view === "thread" ? [more, conversationMenu.element] : view === "dashboard" ? [actions] : []),
      );
      actions.replaceChildren(search);
    },
    setState: conversationMenu.setState,
    setPending(pending) {
      dot.hidden = !pending;
    },
  };
}
