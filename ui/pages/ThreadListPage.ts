import { byUpdated, markOf, rowDataOf, STATE_LABEL } from "../client/overview";
import type { ThreadState, ThreadSummary } from "../client/types";
import { createSegmentedControl } from "../components/SegmentedControl";
import { createSettingsGroup } from "../components/SettingsGroup";
import { createThreadRow } from "../components/ThreadRow";
import "./ThreadListPage.css";

export type ThreadListPage = {
  element: HTMLElement;
  render: (threads: readonly ThreadSummary[], state: ThreadState) => void;
};

/**
 * すべてのスレッドを、Open・Closedに分けて更新の新しい順に並べる。閉じたスレッドはここでだけ見る。
 * 件数は増えると読むのが煩わしいので出さない。
 */
export function createThreadListPage(me: string, callbacks: {
  onOpenThread: (id: string) => void;
  onSelectState: (state: ThreadState) => void;
}): ThreadListPage {
  const page = document.createElement("div");
  page.className = "thread-list";
  const tabs = createSegmentedControl("スレッドの状態", ["open", "closed"] as const, callbacks.onSelectState);
  const group = createSettingsGroup({});
  page.append(tabs.element, group.element);
  return {
    element: page,
    render(threads, state) {
      const now = Date.now();
      tabs.setLabels(STATE_LABEL);
      tabs.select(state);
      const rows = threads.filter((t) => t.state === state).sort(byUpdated);
      group.setRows(rows.map((t) => createThreadRow(rowDataOf(t, now), { mark: state === "open" ? markOf(t, me) : null, onSelect: () => callbacks.onOpenThread(t.id) })));
      group.setNote(rows.length === 0 ? `${STATE_LABEL[state]}のスレッドはありません。` : "");
    },
  };
}
