import { createIcon } from "./Icon";
import "./ConversationIcon.css";

export function createConversationIcon(running: boolean): HTMLElement {
  // TODO(repository-icon): レポには1対1の固定アイコンを用意する。URL・ローカルパス対応とワークスペースの扱いは後回しにする。
  const icon = document.createElement("span");
  icon.className = "conversation-icon";
  icon.dataset.running = String(running);
  if (running) {
    icon.setAttribute("role", "img");
    icon.setAttribute("aria-label", "ランニング");
  } else {
    icon.setAttribute("aria-hidden", "true");
    icon.append(createIcon("chat"));
  }
  return icon;
}
