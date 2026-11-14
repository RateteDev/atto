import type { ThreadState } from "../client/types";
import "./ThreadRow.css";

export type ThreadRowData = {
  title: string;
  state: ThreadState;
  /** 最後に書いた人の名前と顔。投稿が無いスレッドはnull。 */
  last: { name: string; avatar: HTMLElement; excerpt: string } | null;
  updated: string;
  postCount: number;
};

/**
 * ダッシュボードと一覧のスレッドの1行。左に最後に書いた人の顔、右に題・誰がいつ書いたか・最後の投稿の1行目を置く。
 * 閉じたスレッドが混ざる場所だけ、閉じていることを添える。
 * 並べたときに行の高さがそろうよう、抜粋が無いスレッドでも3行目を置き、返信が無いことを示す。
 */
export function createThreadRow(
  data: ThreadRowData,
  options: { showState?: boolean; showCount?: boolean; onSelect: () => void },
): HTMLElement {
  const row = document.createElement("button");
  row.type = "button";
  row.className = "thread-row";
  const face = data.last?.avatar ?? Object.assign(document.createElement("span"), { className: "avatar" });
  face.classList.add("thread-row-face");
  const text = document.createElement("span");
  text.className = "thread-row-text";
  const title = document.createElement("span");
  title.className = "thread-row-title";
  title.textContent = data.title;
  const meta = document.createElement("span");
  meta.className = "thread-row-meta";
  const parts = [data.last?.name, data.updated, options.showCount ? `${data.postCount}件` : null].filter(Boolean);
  meta.textContent = parts.join(" · ");
  if (options.showState && data.state === "closed") {
    const chip = document.createElement("span");
    chip.className = "thread-row-chip";
    chip.textContent = "閉じた";
    meta.prepend(chip);
  }
  const excerpt = document.createElement("span");
  excerpt.className = "thread-row-excerpt";
  excerpt.textContent = data.last?.excerpt || (data.last ? "返信はまだありません" : "投稿はまだありません");
  excerpt.dataset.empty = String(!data.last?.excerpt);
  text.append(title, meta, excerpt);
  row.append(face, text);
  row.addEventListener("click", options.onSelect);
  return row;
}
