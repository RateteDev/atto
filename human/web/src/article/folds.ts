import { createIcon } from "../components/Icon";

export function enhanceFolds(root: HTMLElement): void {
  for (const summary of root.querySelectorAll<HTMLElement>("details.fold > summary")) {
    const mark = createIcon("next");
    mark.classList.add("fold-mark");
    summary.prepend(mark);
  }
}
