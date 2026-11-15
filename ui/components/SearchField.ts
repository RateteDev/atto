import { createIcon } from "./Icon";
import "./SearchField.css";

export type SearchField = {
  element: HTMLElement;
  focus: () => void;
};

/**
 * 角の丸い検索の欄。入れた文字は打つたびに onInput へ渡し、右の消すボタンで空にする。
 * trailing は欄の右端に置く操作で、検索と組み合わせて使うもの（一覧の絞り込みなど）を渡す。
 */
export function createSearchField(options: {
  placeholder: string;
  onInput: (value: string) => void;
  trailing?: HTMLElement;
}): SearchField {
  const box = document.createElement("label");
  box.className = "search-field";
  const input = document.createElement("input");
  input.type = "text";
  input.className = "search-field-input";
  input.placeholder = options.placeholder;
  input.enterKeyHint = "search";
  input.autocomplete = "off";
  input.setAttribute("aria-label", options.placeholder);
  const clear = document.createElement("button");
  clear.type = "button";
  clear.className = "search-field-clear pressable";
  clear.hidden = true;
  clear.setAttribute("aria-label", "入力を消す");
  clear.append(createIcon("clear"));
  input.addEventListener("input", () => {
    clear.hidden = input.value === "";
    options.onInput(input.value);
  });
  // 確定するとキーボードを閉じ、結果を見渡せるようにする。
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) input.blur();
  });
  clear.addEventListener("click", () => {
    input.value = "";
    clear.hidden = true;
    options.onInput("");
    input.focus();
  });
  box.append(createIcon("search"), input, clear, ...(options.trailing ? [options.trailing] : []));
  return { element: box, focus: () => input.focus() };
}
