import { createIcon } from "../components/Icon";
import { copyWithFeedback } from "./clipboard";

function copyButton(
  source: () => string,
  label = "コードをコピー",
): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "code-copy pressable";
  button.setAttribute("aria-label", label);
  button.title = label;
  button.append(createIcon("copy"));
  button.addEventListener("click", () => {
    void copyWithFeedback(source(), button);
  });
  return button;
}

function wrapButton(target: HTMLElement): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "code-wrap pressable";
  button.setAttribute("aria-label", "折り返し");
  button.title = "折り返し";
  const show = (wrapped: boolean) => {
    target.dataset.wrap = String(wrapped);
    button.setAttribute("aria-pressed", String(wrapped));
    button.replaceChildren(createIcon(wrapped ? "wrap" : "noWrap"));
  };
  button.addEventListener("click", () => show(target.dataset.wrap !== "true"));
  show(true);
  return button;
}

function codeActions(...buttons: HTMLButtonElement[]): HTMLElement {
  const actions = document.createElement("span");
  actions.className = "code-actions";
  actions.append(...buttons);
  return actions;
}

function enhanceBlock(block: HTMLElement): void {
  const header = block.querySelector<HTMLElement>(
    ":scope > .code-block-header",
  );
  const pre = block.querySelector<HTMLElement>(":scope > pre");
  if (!header || !pre) return;
  header.append(codeActions(wrapButton(block), copyButton(() => pre.textContent ?? "")));
}

/** 通常のMarkdownのコードブロックにも、厳格Markdownと同じ枠・言語名・コピーを付ける。 */
export function enhancePlainCodeBlocks(root: HTMLElement): void {
  for (const pre of root.querySelectorAll<HTMLElement>("pre")) {
    if (
      pre.closest(".code-block-wrapper") ||
      pre.classList.contains("article-plain")
    ) {
      continue;
    }
    const code = pre.querySelector<HTMLElement>(":scope > code");
    if (!code) continue;
    const language =
      /(?:^|\s)language-([^\s]+)/.exec(code.className)?.[1] ?? "text";
    const wrapper = document.createElement("div");
    wrapper.className = "code-block-wrapper";
    wrapper.dataset.language = language;
    const header = document.createElement("div");
    header.className = "code-block-header";
    const label = document.createElement("span");
    label.className = "code-lang";
    label.textContent = language;
    header.append(
      label,
      codeActions(
        wrapButton(wrapper),
        copyButton(() => pre.textContent?.replace(/\n$/, "") ?? ""),
      ),
    );
    pre.classList.add("code-block-body");
    pre.dataset.language = language;
    pre.tabIndex = 0;
    pre.replaceWith(wrapper);
    wrapper.append(header, pre);
  }
}

/** コードブロックにコピーの操作を足し、コードグループをラベルのタブで切り替えられるようにする。 */
export function enhanceCode(root: HTMLElement): void {
  for (const block of root.querySelectorAll<HTMLElement>(
    ".code-block-wrapper",
  )) {
    enhanceBlock(block);
  }
  for (const group of root.querySelectorAll<HTMLElement>(".code-group")) {
    const blocks = [
      ...group.querySelectorAll<HTMLElement>(":scope > .code-block-wrapper"),
    ];
    for (const block of blocks) {
      block
        .querySelector<HTMLElement>(":scope > .code-block-header > .code-actions")
        ?.remove();
      delete block.dataset.wrap;
    }
    const tabs = document.createElement("div");
    tabs.className = "code-tabs";
    tabs.setAttribute("role", "tablist");
    const buttons = blocks.map((block, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "code-tab";
      button.setAttribute("role", "tab");
      button.textContent =
        block.querySelector(".code-group-label")?.textContent ?? `${index + 1}`;
      return button;
    });
    let selected = 0;
    function select(index: number): void {
      selected = index;
      blocks.forEach((block, blockIndex) => {
        block.hidden = blockIndex !== index;
      });
      buttons.forEach((button, buttonIndex) => {
        button.setAttribute("aria-selected", String(buttonIndex === index));
      });
    }
    buttons.forEach((button, index) => {
      button.addEventListener("click", () => select(index));
    });
    tabs.append(...buttons);
    const bar = document.createElement("div");
    bar.className = "code-group-bar";
    bar.append(
      tabs,
      codeActions(
        wrapButton(group),
        copyButton(() => {
          const block = blocks[selected];
          return (
            block?.querySelector<HTMLElement>(":scope > pre")?.textContent ?? ""
          );
        }, "表示中のコードをコピー"),
      ),
    );
    group.prepend(bar);
    select(0);
  }
}
