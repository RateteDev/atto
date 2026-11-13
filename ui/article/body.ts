// 描画準備した本文をHTMLにして、Meplyと同じ部品で整える。流れはMeplyの ArticleBody と同じにしている。
import { renderArticleBody } from "@yomilo/html/engine";
import type { PreparedBody } from "./prepare";
import { enhanceCode, enhancePlainCodeBlocks } from "./code";
import { enhanceDecorations } from "./decorations";
import { enhanceFigures, type ZoomTarget } from "./figures";
import { enhanceFolds } from "./folds";
import { replaceRejected } from "./rejected";
import "../components/MarkdownContent.css";
import "../components/CodeBlock.css";
import "../components/Callout.css";
import "../components/ArticleMedia.css";
import "../components/FoldSection.css";

export function enhanceTables(root: HTMLElement): void {
  for (const table of root.querySelectorAll("table")) {
    let wrapper = table.parentElement;
    if (!wrapper?.classList.contains("table-wrap")) {
      wrapper = document.createElement("div");
      wrapper.className = "table-wrap";
      table.replaceWith(wrapper);
      wrapper.append(table);
    }
    wrapper.tabIndex = 0;
    wrapper.setAttribute("role", "region");
    wrapper.setAttribute("aria-label", "横にスクロールできる表");
  }
}

/** 描画準備した本文を描く。規約に反した部分だけは、通常のMarkdownの整えを当てる。 */
export function renderPreparedBody(prepared: PreparedBody, zoom: (target: ZoomTarget) => void): HTMLElement {
  const content = document.createElement("div");
  content.className = "markdown-content";
  const { title, html } = renderArticleBody(prepared.segments);
  const body = document.createElement("div");
  body.className = "article-body";
  body.innerHTML = html;
  enhanceTables(body);
  enhanceFolds(body);
  enhanceCode(body);
  enhanceFigures(body, zoom);
  enhanceDecorations(body);
  for (const fallback of replaceRejected(body, prepared.segments, prepared.rejected)) {
    enhanceTables(fallback);
    enhancePlainCodeBlocks(fallback);
  }
  if (title) {
    const heading = document.createElement("h1");
    heading.className = "article-title";
    heading.textContent = title;
    content.append(heading);
  }
  content.append(body);
  return content;
}

/** 描画準備の無い投稿（準備の前の投稿や、準備に失敗した投稿）を、同じ見た目の枠で通常のMarkdownとして描く。 */
export function renderMarkdownBody(html: string): HTMLElement {
  const content = document.createElement("div");
  content.className = "markdown-content";
  content.innerHTML = html;
  enhanceTables(content);
  enhancePlainCodeBlocks(content);
  return content;
}
