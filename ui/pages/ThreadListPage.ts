import { byUpdated, rowDataOf } from "../client/overview";
import type { ThreadState, ThreadSummary } from "../client/types";
import { createSegmentedControl } from "../components/SegmentedControl";
import { createSettingsGroup } from "../components/SettingsGroup";
import { createThreadRow } from "../components/ThreadRow";
import "./ThreadListPage.css";

export type ThreadListPage = {
  element: HTMLElement;
  render: (threads: readonly ThreadSummary[], state: ThreadState) => void;
};

const LABELS: Record<ThreadState, string> = { open: "開いている", closed: "閉じた" };

/** すべてのスレッドを、開いている・閉じたに分けて更新の新しい順に並べる。閉じたスレッドはここでだけ見る。 */
export function createThreadListPage(callbacks: {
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
      const count = (s: ThreadState) => threads.filter((t) => t.state === s).length;
      tabs.setLabels({ open: `${LABELS.open} ${count("open")}`, closed: `${LABELS.closed} ${count("closed")}` });
      tabs.select(state);
      const rows = threads.filter((t) => t.state === state).sort(byUpdated);
      group.setRows(rows.map((t) => createThreadRow(rowDataOf(t, now), { showCount: true, onSelect: () => callbacks.onOpenThread(t.id) })));
      group.setNote(rows.length === 0 ? `${LABELS[state]}スレッドはありません。` : "");
    },
  };
}
