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

function enhanceBlock(block: HTMLElement): void {
  const header = block.querySelector<HTMLElement>(
    ":scope > .code-block-header",
  );
  const pre = block.querySelector<HTMLElement>(":scope > pre");
  if (!header || !pre) return;
  header.append(copyButton(() => pre.textContent ?? ""));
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
      copyButton(() => pre.textContent?.replace(/\n$/, "") ?? ""),
    );
    pre.classList.add("engine-code");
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
    // グループのコピーはタブ列に1つ置き、各ブロックのヘッダーは見せない。
    for (const block of blocks) {
      block
        .querySelector<HTMLElement>(":scope > .code-block-header > .code-copy")
        ?.remove();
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
      copyButton(() => {
        const block = blocks[selected];
        return (
          block?.querySelector<HTMLElement>(":scope > pre")?.textContent ?? ""
        );
      }, "表示中のコードをコピー"),
    );
    group.prepend(bar);
    select(0);
  }
}
