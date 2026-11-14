import { byUpdated, markOf, rowDataOf, STATE_LABEL } from "../client/overview";
import type { ThreadState, ThreadSummary } from "../client/types";
import { createIconButton } from "../components/IconButton";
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
 * 件数は増えると読むのが煩わしいので出さない。右下の＋から新しいスレッドを立てる。
 */
export function createThreadListPage(me: string, callbacks: {
  onOpenThread: (id: string) => void;
  onSelectState: (state: ThreadState) => void;
  onNewThread: () => void;
}): ThreadListPage {
  const page = document.createElement("div");
  page.className = "thread-list";
  const tabs = createSegmentedControl("スレッドの状態", ["open", "closed"] as const, callbacks.onSelectState);
  const group = createSettingsGroup({});
  const create = createIconButton("plus", "新しいスレッドを立てる", "thread-list-new");
  create.addEventListener("click", callbacks.onNewThread);
  page.append(tabs.element, group.element, create);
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
