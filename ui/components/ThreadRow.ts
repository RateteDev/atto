import { createRelativeTime } from "../client/format";
import { STATE_LABEL } from "../client/overview";
import { createIcon, type IconName } from "./Icon";
import "./ThreadRow.css";

/** 行の2行目の頭に添える印。返事待ちは所有者の番であること、closedは閉じていることを示す。 */
export type ThreadRowMark = "waiting" | "closed";

/** 印は文字でなくアイコンで示し、名前は画面の読み上げに渡す。Closedはダッシュボードの入口や閉じる操作と同じ箱にする。 */
const MARKS: Record<ThreadRowMark, { icon: IconName; label: string }> = {
  waiting: { icon: "waiting", label: "Waiting" },
  closed: { icon: "archive", label: STATE_LABEL.closed },
};

export type ThreadRowData = {
  title: string;
  /** 最後に書いた人の名前と顔。投稿が無いスレッドはnull。検索で絞っている間は、語が当たった投稿を入れ、抜粋の語を強調する。 */
  last: { name: string | null; avatar: HTMLElement; excerpt: string | Node } | null;
  /** 行に添える時刻。スレッドの更新、検索で絞っている間は当たった投稿の時刻。 */
  updated: number;
};

/**
 * ダッシュボードと一覧のスレッドの1行。左に最後に書いた人の顔、右に2行の文字を置く。
 * 1行目は題と更新の時刻、2行目は最後の投稿の抜粋で、エージェントの投稿なら名前を頭に添える。
 * 印は2行目の右端に置き、1行目の時刻と縦にそろえる。2行目はどの行も抜粋から始まる。
 * 並べたときに高さがそろうよう、中身によらず2行に決め、はみ出しは省略する。抜粋が無ければ返信が無いことを示す。
 */
export function createThreadRow(
  data: ThreadRowData,
  options: { mark: ThreadRowMark | null; onSelect: () => void },
): HTMLElement {
  const row = document.createElement("button");
  row.type = "button";
  row.className = "thread-row";
  const face = data.last?.avatar ?? Object.assign(document.createElement("span"), { className: "avatar" });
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
