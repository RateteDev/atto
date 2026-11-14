import { createIconButton } from "./IconButton";
import "./PageHeader.css";

export type PageHeader = {
  element: HTMLElement;
  setTitle: (title: string) => void;
};

/** 重ねて開くページの見出し。戻るボタンを左に、題を中央に置き、長い題は省略して示す。 */
export function createPageHeader(
  title: string,
  onBack: () => void,
): PageHeader {
  const header = document.createElement("header");
  header.className = "page-header";
  const back = createIconButton("back", "戻る", "page-header-back");
  back.addEventListener("click", onBack);
  const heading = document.createElement("h1");
  heading.className = "page-header-title";
  heading.textContent = title;
  header.append(back, heading);
  return {
    element: header,
    setTitle(next) {
      heading.textContent = next;
    },
  };
}
