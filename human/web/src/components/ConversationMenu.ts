import type { ThreadState } from "../client/types";
import { createBottomSheet } from "./BottomSheet";
import { createMenuItem } from "./MenuItem";

export type ConversationMenu = {
  element: HTMLElement;
  /** 開いているスレッドの状態。アーカイブする・戻すの文言を合わせる。 */
  setState: (state: ThreadState) => void;
};

/** 開いているスレッドの操作。ボタンを押すと下から上がるシートで開く。投稿を1つずつ直す・消す操作は持たない。 */
export function createConversationMenu(
  anchor: HTMLButtonElement,
  callbacks: {
    /** itemは選んだ項目で、コピーの結果をそこへ示す。 */
    onCopyLink: (item: HTMLElement) => Promise<void>;
    onSetState: (state: ThreadState) => void;
    onRename: () => void;
    onChangeIcon: () => void;
    onDelete: () => void;
    onShare: () => void;
  },
): ConversationMenu {
  const sheet = createBottomSheet("スレッドの操作");
  let state: ThreadState = "open";
  anchor.setAttribute("aria-haspopup", "dialog");
  anchor.addEventListener("click", () => {
    const copy = createMenuItem({
      icon: "copy",
      label: "リンクをコピー",
      onSelect: () => void callbacks.onCopyLink(copy).then(sheet.close),
    });
    const stateAction = createMenuItem({
      icon: "archive",
      label: state === "archived" ? "アーカイブから戻す" : "アーカイブ",
      onSelect: () => {
        sheet.close();
        callbacks.onSetState(state === "archived" ? "open" : "archived");
      },
    });
    const rename = createMenuItem({
      icon: "edit",
      label: "名前を変える",
      onSelect: () => {
        sheet.close();
        callbacks.onRename();
      },
    });
    const icon = createMenuItem({
      icon: "user",
      label: "アイコンを変える",
      onSelect: () => {
        sheet.close();
        callbacks.onChangeIcon();
      },
    });
    const share = createMenuItem({
      icon: "web",
      label: "共有HTMLを作る",
      onSelect: () => {
        sheet.close();
        callbacks.onShare();
      },
    });
    const remove = createMenuItem({
      icon: "delete",
      label: "削除",
      danger: true,
      onSelect: () => {
        sheet.close();
        callbacks.onDelete();
      },
    });
    sheet.open([rename, icon, copy, share, stateAction, remove]);
  });
  return {
    element: sheet.element,
    setState(next) {
      state = next;
    },
  };
}
