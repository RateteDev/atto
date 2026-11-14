import { createConversationIcon } from "./ConversationIcon";
import "./SearchResultRow.css";

/**
 * 検索結果の1行。スレッドの題を示す。Meplyは題だけで探すが、Itoguchiは投稿の本文で探すので、
 * 一致した投稿の抜粋を題の下に添える。
 */
export function createSearchResultRow(
  title: string,
  snippet: Node | null,
  onSelect: () => void,
): HTMLElement {
  const row = document.createElement("button");
  row.type = "button";
  row.className = "search-result";
  const tile = document.createElement("span");
  tile.className = "search-result-tile";
  tile.append(createConversationIcon(false));
  const text = document.createElement("span");
  text.className = "search-result-text";
  const name = document.createElement("span");
  name.className = "search-result-title";
  name.textContent = title;
  text.append(name);
  if (snippet) {
    const line = document.createElement("span");
    line.className = "search-result-snippet";
    line.append(snippet);
    text.append(line);
  }
  row.append(tile, text);
  row.addEventListener("click", onSelect);
  return row;
}
