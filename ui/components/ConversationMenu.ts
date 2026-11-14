import type { ThreadState } from "../client/types";
import { createMenuItem } from "./MenuItem";
import { createPopupMenu } from "./PopupMenu";

export type ConversationMenu = {
  element: HTMLElement;
  /** 開いているスレッドの状態。閉じる・開き直すの文言を合わせる。 */
  setState: (state: ThreadState) => void;
};

/** 開いているスレッドの操作。投稿を直す・消す操作は持たない。 */
export function createConversationMenu(
  anchor: HTMLButtonElement,
  callbacks: {
    /** itemは選んだ項目で、コピーの結果をそこへ示す。 */
    onCopyLink: (item: HTMLElement) => Promise<void>;
    onSetState: (state: ThreadState) => void;
  },
): ConversationMenu {
  const popup = createPopupMenu(anchor, {
    label: "スレッドの操作",
    placement: "below-end",
  });
  let state: ThreadState = "open";
  const copy = createMenuItem({
    icon: "copy",
    label: "リンクをコピー",
    onSelect: () => void callbacks.onCopyLink(copy).then(popup.close),
  });
  const stateAction = createMenuItem({
    icon: "archive",
    label: "閉じる",
    onSelect: () => {
      popup.close();
      callbacks.onSetState(state === "closed" ? "open" : "closed");
    },
  });
  popup.element.append(copy, stateAction);
  return {
    element: popup.element,
    setState(next) {
      state = next;
      const label = stateAction.querySelector(".menu-item-label");
      if (label) label.textContent = state === "closed" ? "開き直す" : "閉じる";
    },
  };
}
