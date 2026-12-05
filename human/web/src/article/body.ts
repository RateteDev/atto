// 描画準備した本文をHTMLにして、表・コード・図などの部品で整える。
import type { PreparedBody } from "@atto/article/prepare";
import { enhanceCode, enhancePlainCodeBlocks } from "./code";
import { enhanceDecorations } from "./decorations";
import { enhanceFigures, type ZoomTarget } from "./figures";
import { enhanceFolds } from "./folds";
import { replaceRejected } from "./rejected";
import { renderArticle } from "@atto/article/render";
import { currentTimeZone } from "../client/format";
import "../components/MarkdownContent.css";
import "../components/CodeBlock.css";
import "../components/Callout.css";
import "../components/ArticleMedia.css";
import "../components/FoldSection.css";

/**
 * 表を横に送れる枠で包み、列の数をCSSへ渡す。CSSは列の数に下限の幅を掛けた幅を表の最小の幅にするので、
 * 列が少ない表は折り返して画面に収まり、列が多くて1列が読めない細さになる表だけが横に送れるようになる。
 */
export function enhanceTables(root: HTMLElement): void {
  for (const table of root.querySelectorAll("table")) {
    let wrapper = table.parentElement;
    if (!wrapper?.classList.contains("table-wrap")) {
      wrapper = document.createElement("div");
      wrapper.className = "table-wrap";
      table.replaceWith(wrapper);
      wrapper.append(table);
    }
    const columns = Math.max(0, ...[...table.rows].map((row) => [...row.cells].reduce((sum, cell) => sum + cell.colSpan, 0)));
    table.style.setProperty("--table-columns", String(columns));
  }
}

/** コードをこの行数より長く書いたら畳み、「すべて表示」で開く。 */
const CODE_FOLD_LINES = 15;

/**
 * 横に送れる表とコードに、まだ続きがある側を data-overflow（start・end）で示す。CSSがその側の端を薄くして、横に送れることを伝える。
 * 描いた直後は大きさが決まっていないので、大きさが変わるたびと送るたびに確かめ直す。
 */
function trackOverflow(root: HTMLElement): void {
  /** 横に送れる表だけを、キーボードで送れる名前付きの領域にする。画面に収まっている表には、送れるという名前を付けない。 */
  const labelScrollable = (el: HTMLElement, scrollable: boolean) => {
    if (scrollable === (el.getAttribute("role") === "region")) return;
    if (scrollable) {
      el.tabIndex = 0;
      el.setAttribute("role", "region");
      el.setAttribute("aria-label", "横にスクロールできる表");
    } else {
      el.removeAttribute("tabindex");
      el.removeAttribute("role");
      el.removeAttribute("aria-label");
    }
  };
  for (const el of root.querySelectorAll<HTMLElement>(".table-wrap, pre.code-block-body")) {
    const update = () => {
      const sides = [el.scrollLeft > 1 ? "start" : "", el.scrollLeft + el.clientWidth < el.scrollWidth - 1 ? "end" : ""];
      el.dataset.overflow = sides.filter(Boolean).join(" ");
      if (el.classList.contains("table-wrap")) labelScrollable(el, el.scrollWidth > el.clientWidth + 1);
    };
    new ResizeObserver(update).observe(el);
    el.addEventListener("scroll", update, { passive: true });
  }
}

/** 長いコードは先頭だけを見せて畳み、押すと全部を開く。開いたあとはもう一度押して畳める。 */
function foldLongCode(root: HTMLElement): void {
  for (const wrapper of root.querySelectorAll<HTMLElement>(".code-block-wrapper")) {
    const pre = wrapper.querySelector<HTMLElement>(":scope > pre");
    const lines = (pre?.textContent ?? "").replace(/\n$/, "").split("\n").length;
    if (!pre || lines <= CODE_FOLD_LINES) continue;
    wrapper.style.setProperty("--code-fold-lines", String(CODE_FOLD_LINES));
    wrapper.dataset.folded = "true";
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "code-fold-toggle";
    const show = (folded: boolean) => {
      wrapper.dataset.folded = String(folded);
      toggle.textContent = folded ? `すべて表示（${lines}行）` : "畳む";
      toggle.setAttribute("aria-expanded", String(!folded));
    };
    toggle.addEventListener("click", () => show(wrapper.dataset.folded !== "true"));
    show(true);
    wrapper.append(toggle);
  }
}

/** diffのコードは、足した行と消した行を色で分ける。 */
function colorDiffs(root: HTMLElement): void {
  for (const code of root.querySelectorAll<HTMLElement>('.code-block-wrapper[data-language="diff"] pre > code')) {
    const lines = (code.textContent ?? "").replace(/\n$/, "").split("\n");
    code.replaceChildren(
      ...lines.map((line) => {
        const span = document.createElement("span");
        span.className = "diff-line";
        span.dataset.kind = line.startsWith("+") ? "add" : line.startsWith("-") ? "remove" : line.startsWith("@@") ? "hunk" : "context";
        span.textContent = `${line}\n`;
        return span;
      }),
    );
  }
}

/** コードと表に、畳む・色分け・続きの印を当てる。描画準備のある本文にも無い本文にも同じく当てる。 */
function enhanceBlocks(root: HTMLElement): void {
  colorDiffs(root);
  foldLongCode(root);
  trackOverflow(root);
}

/** 描画準備した本文を描く。規約に反した部分だけは、通常のMarkdownの整えを当てる。 */
export function renderPreparedBody(prepared: PreparedBody, zoom: (target: ZoomTarget) => void): HTMLElement {
  const content = document.createElement("div");
  content.className = "markdown-content";
  const { title, html } = renderArticle(prepared.segments, currentTimeZone());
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
  enhanceBlocks(body);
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
  enhanceBlocks(content);
  return content;
}
