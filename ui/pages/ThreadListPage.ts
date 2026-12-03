import { call } from "../client/api";
import { play } from "../client/motion";
import { isFiltering, matchesFilter, PERIOD_LABEL, type ThreadFilter } from "../client/filter";
import { byUpdated, hitRowDataOf, isUnread, rowDataOf, STATE_LABEL } from "../client/overview";
import { displayName } from "../client/profiles";
import { tagView } from "../client/tags";
import type { Post, ThreadState, ThreadSummary } from "../client/types";
import { createChip } from "../components/Chip";
import { createIconButton } from "../components/IconButton";
import { createSearchField } from "../components/SearchField";
import { createSegmentedControl } from "../components/SegmentedControl";
import { createSettingsGroup } from "../components/SettingsGroup";
import { createThreadRow } from "../components/ThreadRow";
import "./ThreadListPage.css";

export type ThreadListPage = {
  element: HTMLElement;
  render: (threads: readonly ThreadSummary[], state: ThreadState, filter: ThreadFilter) => void;
};

const SEARCH_DELAY_MILLISECONDS = 250;

/**
 * すべてのスレッドを、Open・Archivedに分けて更新の新しい順に並べる。アーカイブしたスレッドはここでだけ見る。
 * 件数は増えると読むのが煩わしいので出さない。右下の＋から新しいスレッドを立てる。
 * タブの下の検索の欄に語を入れると、投稿の本文に語を含むスレッドだけを、当たった新しい順に残す。検索はタブと絞り込みの条件と重ねて効く。
 * 欄の右端から絞り込みのページを開き、絞り込んでいる間は条件を欄の下に×付きの札で並べ、押すとその条件だけを外す。
 */
export function createThreadListPage(me: string, callbacks: {
  onOpenThread: (id: string, seq?: number) => void;
  onOpenFilter: () => void;
  onSelectState: (state: ThreadState) => void;
  onNewThread: () => void;
  onChangeFilter: (filter: ThreadFilter) => void;
}): ThreadListPage {
  const page = document.createElement("div");
  page.className = "thread-list";
  const tabs = createSegmentedControl("スレッドの状態", ["open", "archived"] as const, callbacks.onSelectState);
  const group = createSettingsGroup({});
  const unreadGroup = createSettingsGroup({ title: "未読" });
  const readGroup = createSettingsGroup({ title: "既読" });
  const create = createIconButton("plus", "新しいスレッドを立てる", "thread-list-new");
  create.addEventListener("click", callbacks.onNewThread);
  const chips = document.createElement("div");
  chips.className = "thread-list-filters";
  chips.setAttribute("aria-label", "絞り込みの条件");
  const filterButton = createIconButton("filter", "スレッドを絞り込む", "thread-list-filter");
  filterButton.addEventListener("click", callbacks.onOpenFilter);
  // 押下で欄のフォーカスが外れてキーボードが閉じ、画面の高さが変わってclickが届かないことがあるので、フォーカスを動かさない。
  filterButton.addEventListener("pointerdown", (event) => event.preventDefault());
  const search = createSearchField({ placeholder: "スレッドを検索", onInput: onQuery, trailing: filterButton });
  page.append(tabs.element, search.element, chips, group.element, unreadGroup.element, readGroup.element, create);

  let shown: { threads: readonly ThreadSummary[]; state: ThreadState; filter: ThreadFilter } | null = null;
  let drawnState: ThreadState | null = null;
  let query = "";
  /** 語が当たったスレッドと、その中で一番新しく当たった投稿。語を入れていない間はnull。 */
  let hits: Map<string, Post> | null = null;
  let timer: number | undefined;

  function onQuery(value: string): void {
    query = value.trim();
    window.clearTimeout(timer);
    if (!query) {
      hits = null;
      draw();
      return;
    }
    // 結果が届くまでは前の語の結果を残し、打つたびに一覧が空になってちらつくのを避ける。
    const q = query;
    timer = window.setTimeout(async () => {
      const found = await call<Post[]>(`/api/search?q=${encodeURIComponent(q)}`);
      if (q !== query) return;
      hits = new Map(found.map((p) => [p.thread_id, p]));
      draw();
    }, SEARCH_DELAY_MILLISECONDS);
  }

  function draw(): void {
    if (!shown) return;
    const { threads, state, filter } = shown;
    const now = Date.now();
    tabs.setLabels(STATE_LABEL);
    tabs.select(state);
    renderChips(filter);
    filterButton.dataset.active = String(isFiltering(filter));
    // Open・Archivedを替えたときは、行が入れ替わったことが分かるよう一覧を下から出し直す。投稿が届いて描き直すだけのときは動かさない。
    if (drawnState !== null && drawnState !== state) play(group.element, "rise");
    drawnState = state;
    const rows = threads.filter((t) => t.state === state && matchesFilter(t, filter, me, now) && (!hits || hits.has(t.id)));
    if (hits) {
      const found = hits;
      rows.sort((a, b) => found.get(b.id)!.created_at - found.get(a.id)!.created_at);
    } else rows.sort(byUpdated);
    const rowOf = (t: ThreadSummary) => {
      const hit = hits?.get(t.id);
      const data = hit ? hitRowDataOf(t, hit, query) : rowDataOf(t);
      return createThreadRow(data, { mark: null, onSelect: () => callbacks.onOpenThread(t.id, hit?.seq) });
    };
    const split = state === "open" && !hits;
    group.setRows(split ? [] : rows.map(rowOf));
    const unread = split ? rows.filter((t) => isUnread(t, me)) : [];
    const read = split ? rows.filter((t) => !isUnread(t, me)) : [];
    unreadGroup.setRows(unread.map(rowOf));
    readGroup.setRows(read.map(rowOf));
    unreadGroup.element.hidden = unread.length === 0;
    readGroup.element.hidden = read.length === 0;
    const narrowed = hits !== null || isFiltering(filter);
    group.setNote(rows.length > 0 ? "" : narrowed ? `当てはまる${STATE_LABEL[state]}のスレッドはありません。` : `${STATE_LABEL[state]}のスレッドはありません。`);
  }

  function renderChips(filter: ThreadFilter): void {
    const chip = (label: string, icon: Parameters<typeof createChip>[0]["icon"], next: ThreadFilter) =>
      createChip({ label, icon, removable: true, ariaLabel: `条件「${label}」を外す`, onSelect: () => callbacks.onChangeFilter(next) });
    chips.replaceChildren(
      ...(filter.waiting ? [chip("Waiting", null, { ...filter, waiting: false })] : []),
      ...filter.participants.map((id) => chip(displayName(id), null, { ...filter, participants: filter.participants.filter((x) => x !== id) })),
      ...filter.tags.map((tag) => {
        const view = tagView(tag);
        return chip(view.label, view.icon, { ...filter, tags: filter.tags.filter((x) => x !== tag) });
      }),
      ...(filter.period !== "all" ? [chip(PERIOD_LABEL[filter.period], null, { ...filter, period: "all" })] : []),
    );
    chips.hidden = !isFiltering(filter);
  }

  return {
    element: page,
    render(threads, state, filter) {
      shown = { threads, state, filter };
      draw();
    },
  };
}
