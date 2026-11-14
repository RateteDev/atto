import { awaitsReply, byUpdated, rowDataOf } from "../client/overview";
import type { ThreadState, ThreadSummary } from "../client/types";
import { createIcon } from "../components/Icon";
import { createSettingsGroup } from "../components/SettingsGroup";
import { createSettingsRow } from "../components/SettingsRow";
import { createThreadRow } from "../components/ThreadRow";
import "./DashboardPage.css";

/** 最近のスレッドに並べる数。全部は一覧で見る。 */
const RECENT_COUNT = 3;

export type Board = { threads: readonly ThreadSummary[]; pending: number };

export type DashboardPage = {
  element: HTMLElement;
  render: (board: Board) => void;
};

/**
 * 起動して最初に開く画面。所有者が次にすることを上から順に並べる。
 * ログインの承認待ちは、通知を持たないので、あるときだけ最上段に出す。
 */
export function createDashboardPage(
  me: string,
  callbacks: {
    onOpenThread: (id: string) => void;
    onOpenList: (state: ThreadState) => void;
    /** 設定を開けない（アプリでない）ときはnull。 */
    onOpenSettings: (() => void) | null;
  },
): DashboardPage {
  const page = document.createElement("div");
  page.className = "dashboard";

  const pending = createSettingsGroup({});
  const waiting = createSettingsGroup({ title: "返事待ち" });
  const counts = document.createElement("div");
  counts.className = "dashboard-counts";
  const recent = createSettingsGroup({ title: "最近のスレッド" });
  page.append(pending.element, waiting.element, counts, recent.element);

  function countTile(state: ThreadState, label: string, count: number): HTMLElement {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "dashboard-count";
    tile.setAttribute("aria-label", `${label}のスレッド ${count}件を一覧で開く`);
    const number = document.createElement("span");
    number.className = "dashboard-count-number";
    number.textContent = String(count);
    const caption = document.createElement("span");
    caption.className = "dashboard-count-label";
    caption.textContent = label;
    const chevron = createIcon("next");
    chevron.classList.add("dashboard-count-chevron");
    tile.append(number, caption, chevron);
    tile.addEventListener("click", () => callbacks.onOpenList(state));
    return tile;
  }

  const row = (thread: ThreadSummary, showState: boolean, now: number) =>
    createThreadRow(rowDataOf(thread, now), { showState, onSelect: () => callbacks.onOpenThread(thread.id) });

  return {
    element: page,
    render(board) {
      const now = Date.now();
      const sorted = [...board.threads].sort(byUpdated);
      const { onOpenSettings } = callbacks;
      pending.setRows(
        board.pending > 0 && onOpenSettings
          ? [createSettingsRow({ kind: "navigate", icon: "key", label: "ログインの承認待ち", value: `${board.pending}件` }, onOpenSettings).element]
          : [],
      );
      const waits = sorted.filter((t) => awaitsReply(t, me));
      waiting.setRows(waits.map((t) => row(t, false, now)));
      waiting.setNote(waits.length === 0 ? "返事を待っているスレッドはありません。" : "");
      counts.replaceChildren(
        countTile("open", "開いている", board.threads.filter((t) => t.state === "open").length),
        countTile("closed", "閉じた", board.threads.filter((t) => t.state === "closed").length),
      );
      recent.setRows([
        ...sorted.slice(0, RECENT_COUNT).map((t) => row(t, true, now)),
        ...(sorted.length > 0 ? [createSettingsRow({ kind: "navigate", icon: "list", label: "すべてのスレッド" }, () => callbacks.onOpenList("open")).element] : []),
      ]);
      recent.setNote(sorted.length === 0 ? "スレッドはまだありません。" : "");
    },
  };
}
