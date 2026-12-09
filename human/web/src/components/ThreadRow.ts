import { createRelativeTime } from "../client/format";
import { STATE_LABEL } from "../client/overview";
import { highlightMentions } from "../client/posts";
import { createIcon, type IconName } from "./Icon";
import "./ThreadRow.css";

/** 行の2行目の頭に添える印。返事待ちは所有者の番であること、archivedはアーカイブしていることを示す。 */
export type ThreadRowMark = "waiting" | "archived";

const MARKS: Record<ThreadRowMark, { icon: IconName; label: string }> = {
  waiting: { icon: "waiting", label: "Waiting" },
  archived: { icon: "archive", label: STATE_LABEL.archived },
};

export type ThreadRowData = {
  title: string;
  icon: HTMLElement;
  /** 最後に書いた人のアイコンと名前。投稿が無いスレッドはnull。検索で絞っている間は、語が当たった投稿を入れ、抜粋の語を強調する。 */
  last: { avatar: HTMLElement; name: string | null; excerpt: string | Node } | null;
  /** 行に添える時刻。スレッドの更新、検索で絞っている間は当たった投稿の時刻。 */
  updated: number;
};

export function createThreadRow(
  data: ThreadRowData,
  options: { mark: ThreadRowMark | null; onSelect: () => void },
): HTMLElement {
  const row = document.createElement("button");
  row.type = "button";
  row.className = "thread-row";
  const face = data.icon;
  face.classList.add("thread-row-face");

  const top = document.createElement("span");
  top.className = "thread-row-line";
  const title = document.createElement("span");
  title.className = "thread-row-title";
  title.textContent = data.title;
  const time = createRelativeTime(data.updated, "thread-row-time");
  top.append(title, time);

  const bottom = document.createElement("span");
  bottom.className = "thread-row-line";
  if (data.last) {
    data.last.avatar.classList.add("thread-row-avatar");
    bottom.append(data.last.avatar);
  }
  const excerpt = document.createElement("span");
  excerpt.className = "thread-row-excerpt";
  if (data.last) {
    if (data.last.name !== null) {
      const name = document.createElement("span");
      name.className = "thread-row-author";
      name.textContent = `${data.last.name}: `;
      excerpt.append(name);
    }
    excerpt.append(data.last.excerpt || "返信はまだありません");
    if (data.last.excerpt) highlightMentions(excerpt);
  } else excerpt.textContent = "投稿はまだありません";
  excerpt.dataset.empty = String(!data.last?.excerpt);
  bottom.append(excerpt);
  if (options.mark) {
    const mark = document.createElement("span");
    mark.className = "thread-row-mark";
    mark.dataset.mark = options.mark;
    mark.setAttribute("role", "img");
    mark.setAttribute("aria-label", MARKS[options.mark].label);
    mark.append(createIcon(MARKS[options.mark].icon));
    bottom.append(mark);
  }

  const text = document.createElement("span");
  text.className = "thread-row-text";
  text.append(top, bottom);
  row.append(face, text);
  row.addEventListener("click", options.onSelect);
  return row;
}
