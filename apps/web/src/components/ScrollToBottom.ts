import { createIconButton } from "./IconButton";
import "./ScrollToBottom.css";

export type ScrollToBottom = {
  element: HTMLButtonElement;
  /** 末尾を見ていない間に新しい投稿が届いたことを、ボタンの上の点で示す。末尾まで送ると消える。 */
  notify: () => void;
  refresh: () => void;
};

/** 会話の末尾から離れている間だけ出る、末尾へ送るボタン。出入りは薄れながら縮む動きで、急に現れたり消えたりしないようにする。 */
export function createScrollToBottom(
  conversation: HTMLElement,
  newer: { exists: () => boolean; jump: () => void },
): ScrollToBottom {
  const button = createIconButton(
    "down",
    "会話の末尾へ移動",
    "scroll-to-bottom",
  );
  const dot = document.createElement("span");
  dot.className = "scroll-to-bottom-dot";
  dot.hidden = true;
  button.append(dot);
  function update(): void {
    const away =
      newer.exists() ||
      conversation.scrollHeight -
        conversation.scrollTop -
        conversation.clientHeight >=
        40;
    button.dataset.visible = String(away);
    // 見えていない間は、押すことも焦点を置くこともできないようにする。
    button.inert = !away;
    if (!away) dot.hidden = true;
  }
  button.addEventListener("click", () => {
    if (newer.exists()) return newer.jump();
    conversation.scrollTo({
      top: conversation.scrollHeight,
      behavior: "smooth",
    });
  });
  conversation.addEventListener("scroll", update, { passive: true });
  new ResizeObserver(update).observe(conversation);
  update();
  return {
    element: button,
    notify() {
      if (button.dataset.visible === "true") dot.hidden = false;
    },
    refresh: update,
  };
}
