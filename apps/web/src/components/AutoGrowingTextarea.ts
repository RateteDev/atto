import "./AutoGrowingTextarea.css";

/** 高さは内容に合わせてCSS（field-sizing）が決める。 */
export function createAutoGrowingTextarea(onInput: (text: string) => void): HTMLTextAreaElement {
  const input = document.createElement("textarea");
  input.className = "composer-input";
  input.rows = 1;
  input.addEventListener("input", () => onInput(input.value));
  return input;
}
