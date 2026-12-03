/** 規約に反したセグメントを通常のMarkdownにしたHTML。サーバーが描画準備のときに作る。 */
export type RejectedSegmentHtml = { index: number; html: string };
import type { PreparedBody } from "@itoguchi/article/prepare";

type RenderSegment = PreparedBody["segments"][number];

/**
 * 記事の描画で規約に反したセグメントが出す原文の段落`p[data-rejected]`を、通常のMarkdownのHTMLに置き換える。
 * 段落は文書の順に出るため、規約に反したセグメントの順と1対1で対応する。
 * 置き換えた部分は本文全体と同じ`.markdown-content`の下にあり、通常のMarkdownの表示と同じ見た目が当たる。
 * 置き換えた部分を返す。表やコードの整えは、通常のMarkdownの本文と同じ処理を呼び出し側が当てる。
 */
export function replaceRejected(
  root: HTMLElement,
  segments: RenderSegment[],
  rejected: RejectedSegmentHtml[],
): HTMLElement[] {
  const html = new Map(rejected.map((item) => [item.index, item.html]));
  const indexes = segments
    .filter((segment) => segment.content.kind === "rejected")
    .map((segment) => segment.index);
  const paragraphs = root.querySelectorAll("p[data-rejected]");
  if (paragraphs.length !== indexes.length) {
    throw new Error(
      `Rejected paragraphs do not match rejected segments: ${paragraphs.length} / ${indexes.length}`,
    );
  }
  return [...paragraphs].map((paragraph, position) => {
    const index = indexes[position] as number;
    const fragment = html.get(index);
    if (fragment === undefined)
      throw new Error(`No Markdown HTML for rejected segment ${index}`);
    const block = document.createElement("div");
    block.dataset.markdownFallback = "";
    block.innerHTML = fragment;
    paragraph.replaceWith(block);
    return block;
  });
}
