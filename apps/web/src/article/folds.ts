import { createIcon } from "../components/Icon";

/** `### >` と `### v` の見出しを、本文を開閉する操作にする。 */
export function enhanceFolds(root: HTMLElement): void {
  for (const section of root.querySelectorAll<HTMLElement>(
    "section[data-fold]",
  )) {
    const heading = section.querySelector<HTMLElement>(":scope > h3");
    if (!heading) continue;
    const open = section.dataset.fold === "open";
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "fold-toggle";
    toggle.setAttribute("aria-expanded", String(open));
    const mark = createIcon("next");
    mark.classList.add("fold-mark");
    const label = document.createElement("span");
    label.className = "fold-label";
    label.append(...heading.childNodes);
    toggle.append(mark, label);
    heading.append(toggle);
    const body = document.createElement("div");
    body.className = "fold-body";
    body.hidden = !open;
    while (heading.nextSibling) body.append(heading.nextSibling);
    section.append(body);
    toggle.addEventListener("click", () => {
      const expanded = toggle.getAttribute("aria-expanded") !== "true";
      toggle.setAttribute("aria-expanded", String(expanded));
      body.hidden = !expanded;
    });
  }
}
