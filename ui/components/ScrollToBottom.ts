import { createIconButton } from "./IconButton";
import "./ScrollToBottom.css";

export function createScrollToBottom(
  conversation: HTMLElement,
): HTMLButtonElement {
  const button = createIconButton(
    "down",
    "会話の末尾へ移動",
    "scroll-to-bottom",
  );
  function update(): void {
    button.hidden =
      conversation.scrollHeight -
        conversation.scrollTop -
        conversation.clientHeight <
      40;
  }
  button.addEventListener("click", () => {
    conversation.scrollTo({
      top: conversation.scrollHeight,
      behavior: "smooth",
    });
  });
  conversation.addEventListener("scroll", update, { passive: true });
  new ResizeObserver(update).observe(conversation);
  return button;
}
