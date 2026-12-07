import type { ThreadState } from "../client/types";
import { createConversationMenu } from "./ConversationMenu";
import { createIconButton } from "./IconButton";
import "./ChatHeader.css";

export type ChatHeaderView = "list" | "new" | "thread";

export type ChatHeader = {
  element: HTMLElement;
  setView: (view: ChatHeaderView) => void;
  setState: (state: ThreadState) => void;
};

export function createChatHeader(options: {
  onOpenSidebar: () => void;
  onCopyLink: (item: HTMLElement) => Promise<void>;
  onSetState: (state: ThreadState) => void;
  onRename: () => void;
  onChangeIcon: () => void;
  onDelete: () => void;
  onShare: () => void;
}): ChatHeader {
  const header = document.createElement("header");
  header.className = "chat-header";
  const menu = createIconButton("menu", "サイドバーを開く", "header-button");
  menu.classList.add("chat-header-menu");
  menu.setAttribute("aria-haspopup", "dialog");
  menu.addEventListener("click", options.onOpenSidebar);

  const more = createIconButton(
    "moreVertical",
    "スレッドの操作を開く",
    "header-button",
  );
  const conversationMenu = createConversationMenu(more, {
    onCopyLink: options.onCopyLink,
    onSetState: options.onSetState,
    onRename: options.onRename,
    onChangeIcon: options.onChangeIcon,
    onDelete: options.onDelete,
    onShare: options.onShare,
  });

  return {
    element: header,
    setView(view) {
      header.dataset.view = view;
      header.replaceChildren(menu, ...(view === "thread" ? [more, conversationMenu.element] : []));
    },
    setState: conversationMenu.setState,
  };
}
