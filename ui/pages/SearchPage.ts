import { call } from "../client/api";
import { STATE_LABEL } from "../client/overview";
import { plainText, titleOf } from "../client/posts";
import { displayName, isHuman } from "../client/profiles";
import type { Hit } from "../client/types";
import type { SidebarThread } from "../components/Sidebar";
import { createSearchField } from "../components/SearchField";
import { createSearchResultRow } from "../components/SearchResultRow";
import "./SearchPage.css";

export type SearchPage = {
  element: HTMLElement;
  focus: () => void;
  /** 開いたまま一覧が更新されたとき、結果を取り直す。 */
  setThreads: (threads: readonly SidebarThread[]) => void;
};

const SEARCH_DELAY_MILLISECONDS = 250;

/** 一致した語の前後を抜き出し、語を強調する。 */
function snippetOf(hit: Hit, query: string): Node {
  const text = plainText(hit.body);
  const fragment = document.createDocumentFragment();
  // スレッドの一覧の行と同じく、所有者の投稿には名前を添えない。
  if (!isHuman(hit.author)) fragment.append(`${displayName(hit.author)}: `);
  const i = text.toLowerCase().indexOf(query.toLowerCase());
  if (i < 0) {
    fragment.append(text.slice(0, 160));
    return fragment;
  }
  // 抜粋は1行に収めるので、一致した語が行の外へ押し出されないよう、前に置く文脈を短くする。
  const start = Math.max(0, i - 8);
  const mark = document.createElement("mark");
  mark.textContent = text.slice(i, i + query.length);
  fragment.append(start > 0 ? "…" : "", text.slice(start, i), mark, text.slice(i + query.length, i + query.length + 140));
  return fragment;
}

/**
 * 検索の画面。何も入れていない間はスレッドを開いている・閉じたに分けて並べ、入れると投稿の本文を場に探させる。
 * 選ぶと、一致した投稿の位置でスレッドを開く。
 */
export function createSearchPage(
  initial: readonly SidebarThread[],
  callbacks: {
    onClose: () => void;
    onOpenThread: (id: string, seq?: number) => void;
  },
): SearchPage {
  const page = document.createElement("section");
  page.className = "search-page";
  page.setAttribute("aria-label", "検索");
  const scroll = document.createElement("div");
  scroll.className = "search-page-scroll";
  let threads = initial;
  let query = "";
  let timer: number | undefined;

  function createNote(text: string): HTMLElement {
    const note = document.createElement("p");
    note.className = "search-page-note";
    note.textContent = text;
    return note;
  }

  function groupedRows(): HTMLElement[] {
    const groups = [
      { title: STATE_LABEL.open, threads: threads.filter((t) => t.state === "open") },
      { title: STATE_LABEL.closed, threads: threads.filter((t) => t.state === "closed") },
    ];
    return groups.flatMap((group) => {
      if (group.threads.length === 0) return [];
      const heading = document.createElement("h2");
      heading.className = "search-page-heading";
      heading.textContent = group.title;
      return [heading, ...group.threads.map((t) => createSearchResultRow(t.title, null, () => callbacks.onOpenThread(t.id)))];
    });
  }

  async function search(q: string): Promise<void> {
    const hits = await call<Hit[]>(`/api/search?q=${encodeURIComponent(q)}`);
    if (q !== query) return;
    scroll.replaceChildren(
      ...(hits.length === 0
        ? [createNote("一致する投稿がありません。")]
        : hits.map((hit) => createSearchResultRow(titleOf(hit.first_body), snippetOf(hit, q), () => callbacks.onOpenThread(hit.thread_id, hit.seq)))),
    );
  }

  function renderBody(): void {
    page.dataset.filtering = String(query !== "");
    window.clearTimeout(timer);
    if (query === "") {
      scroll.replaceChildren(...groupedRows());
      return;
    }
    const q = query;
    timer = window.setTimeout(() => void search(q), SEARCH_DELAY_MILLISECONDS);
  }

  const field = createSearchField({
    onInput: (value) => {
      query = value.trim();
      renderBody();
    },
    onClose: callbacks.onClose,
  });
  renderBody();
  page.append(scroll, field.element);
  return {
    element: page,
    focus: field.focus,
    setThreads(next) {
      threads = next;
      if (query === "") renderBody();
    },
  };
}
