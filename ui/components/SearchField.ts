import { createIcon } from "./Icon";
import { createIconButton } from "./IconButton";
import "./SearchField.css";

export function createSearchField(options: {
  onInput: (value: string) => void;
  onClose: () => void;
}): { element: HTMLElement; focus: () => void } {
  const field = document.createElement("div");
  field.className = "search-field";
  const box = document.createElement("label");
  box.className = "search-field-box";
  const input = document.createElement("input");
  input.type = "text";
  input.className = "search-field-input";
  input.placeholder = "検索";
  input.enterKeyHint = "search";
  input.autocomplete = "off";
  input.setAttribute("aria-label", "投稿を検索");
  const clear = document.createElement("button");
  clear.type = "button";
  clear.className = "search-field-clear";
  clear.hidden = true;
  clear.setAttribute("aria-label", "入力を消す");
  clear.append(createIcon("clear"));
  const close = createIconButton("close", "検索を閉じる", "search-field-close");
  close.addEventListener("click", options.onClose);
  input.addEventListener("input", () => {
    clear.hidden = input.value === "";
    options.onInput(input.value);
  });
  clear.addEventListener("click", () => {
    input.value = "";
    clear.hidden = true;
    options.onInput("");
    input.focus();
  });
  box.append(createIcon("search"), input, clear);
  field.append(box, close);
  return { element: field, focus: () => input.focus() };
}
