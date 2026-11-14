import "./AutoGrowingTextarea.css";

export type AutoGrowingTextarea = {
  element: HTMLTextAreaElement;
  /** 値を差し替えたあとに展開の状態を合わせ直す。 */
  refresh: () => void;
};

/** 高さは内容に合わせてCSS（field-sizing）が決める。ここでは入力中かどうかの展開の状態だけを持つ。 */
export function createAutoGrowingTextarea(
  onInput: (text: string) => void,
  onExpandedChange: (expanded: boolean) => void,
): AutoGrowingTextarea {
  const input = document.createElement("textarea");
  input.className = "composer-input";
  input.rows = 1;
  input.dataset.expanded = "false";

  function updateExpansion(): void {
    const expanded = document.activeElement === input || input.value.length > 0;
    input.dataset.expanded = String(expanded);
    onExpandedChange(expanded);
  }

  input.addEventListener("input", () => {
    updateExpansion();
    onInput(input.value);
  });
  input.addEventListener("focus", updateExpansion);
  input.addEventListener("blur", updateExpansion);
  return { element: input, refresh: updateExpansion };
}
