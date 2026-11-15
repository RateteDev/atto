import { isFiltering, matchesFilter, PERIOD_LABEL, type ThreadFilter } from "../client/filter";
import { byUpdated, markOf, rowDataOf, STATE_LABEL } from "../client/overview";
import { displayName } from "../client/profiles";
import { tagView } from "../client/tags";
import type { ThreadState, ThreadSummary } from "../client/types";
import { createChip } from "../components/Chip";
import { createIconButton } from "../components/IconButton";
import { createSegmentedControl } from "../components/SegmentedControl";
import { createSettingsGroup } from "../components/SettingsGroup";
import { createThreadRow } from "../components/ThreadRow";
import "./ThreadListPage.css";

export type ThreadListPage = {
  element: HTMLElement;
  render: (threads: readonly ThreadSummary[], state: ThreadState, filter: ThreadFilter) => void;
};

/**
 * すべてのスレッドを、Open・Closedに分けて更新の新しい順に並べる。閉じたスレッドはここでだけ見る。
 * 件数は増えると読むのが煩わしいので出さない。右下の＋から新しいスレッドを立てる。
 * 絞り込んでいる間は、条件をタブの下に×付きの札で並べ、押すとその条件だけを外す。
 */
export function createThreadListPage(me: string, callbacks: {
  onOpenThread: (id: string) => void;
  onSelectState: (state: ThreadState) => void;
  onNewThread: () => void;
  onChangeFilter: (filter: ThreadFilter) => void;
}): ThreadListPage {
  const page = document.createElement("div");
  page.className = "thread-list";
  const tabs = createSegmentedControl("スレッドの状態", ["open", "closed"] as const, callbacks.onSelectState);
  const group = createSettingsGroup({});
  const create = createIconButton("plus", "新しいスレッドを立てる", "thread-list-new");
  create.addEventListener("click", callbacks.onNewThread);
  const chips = document.createElement("div");
  chips.className = "thread-list-filters";
  chips.setAttribute("aria-label", "絞り込みの条件");
  page.append(tabs.element, chips, group.element, create);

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
      const now = Date.now();
      tabs.setLabels(STATE_LABEL);
      tabs.select(state);
      renderChips(filter);
      const rows = threads.filter((t) => t.state === state && matchesFilter(t, filter, me, now)).sort(byUpdated);
      group.setRows(rows.map((t) => createThreadRow(rowDataOf(t, now), { mark: state === "open" ? markOf(t, me) : null, onSelect: () => callbacks.onOpenThread(t.id) })));
      group.setNote(rows.length > 0 ? "" : isFiltering(filter) ? `条件に当てはまる${STATE_LABEL[state]}のスレッドはありません。` : `${STATE_LABEL[state]}のスレッドはありません。`);
    },
  };
}
