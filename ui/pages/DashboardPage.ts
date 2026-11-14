import { awaitsReply, byUpdated, rowDataOf } from "../client/overview";
import type { ThreadState, ThreadSummary } from "../client/types";
import { createIcon, type IconName } from "../components/Icon";
import { createThreadRow } from "../components/ThreadRow";
import "./DashboardPage.css";

/** 最近のスレッドに並べる数。全部は一覧で見る。 */
const RECENT_COUNT = 3;

export type DashboardPage = {
  element: HTMLElement;
  render: (threads: readonly ThreadSummary[]) => void;
};

/** 節の見出し。左にアイコンと題、右に件数か、その先の画面へのリンクを置く。 */
function createHeading(icon: IconName, title: string): { element: HTMLElement; side: HTMLElement } {
  const heading = document.createElement("div");
  heading.className = "dashboard-heading";
  const mark = document.createElement("span");
  mark.className = "dashboard-heading-icon";
  mark.append(createIcon(icon));
  const text = document.createElement("h2");
  text.textContent = title;
  const side = document.createElement("span");
  side.className = "dashboard-heading-side";
  heading.append(mark, text, side);
  return { element: heading, side };
}

/** スレッドの行を並べるカード。ほかの働きの行は混ぜない。 */
function createCard(): HTMLElement {
  const card = document.createElement("div");
  card.className = "dashboard-card";
  return card;
}

function createNote(text: string): HTMLElement {
  const note = document.createElement("p");
  note.className = "dashboard-note";
  note.textContent = text;
  return note;
}

/** 起動して最初に開く画面。所有者が次にすることを上から順に並べる。ログインの承認待ちは見出しの通知から開く。 */
export function createDashboardPage(
  me: string,
  callbacks: {
    onOpenThread: (id: string) => void;
    onOpenList: (state: ThreadState) => void;
  },
): DashboardPage {
  const page = document.createElement("div");
  page.className = "dashboard";

  const waiting = document.createElement("section");
  const waitingHeading = createHeading("hourglass", "返事待ち");
  const waitingBody = document.createElement("div");
  waiting.append(waitingHeading.element, waitingBody);

  const counts = document.createElement("div");
  counts.className = "dashboard-counts";

  const recent = document.createElement("section");
  const recentHeading = createHeading("clock", "最近のスレッド");
  const all = document.createElement("button");
  all.type = "button";
  all.className = "dashboard-link";
  all.append("すべて見る", createIcon("next"));
  all.addEventListener("click", () => callbacks.onOpenList("open"));
  recentHeading.side.append(all);
  const recentBody = document.createElement("div");
  recent.append(recentHeading.element, recentBody);

  page.append(waiting, counts, recent);

  function countTile(state: ThreadState, icon: IconName, label: string, count: number): HTMLElement {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "dashboard-count";
    tile.dataset.state = state;
    tile.setAttribute("aria-label", `${label}のスレッド ${count}件を一覧で開く`);
    const mark = document.createElement("span");
    mark.className = "dashboard-count-icon";
    mark.append(createIcon(icon));
    const number = document.createElement("span");
    number.className = "dashboard-count-number";
    number.textContent = String(count);
    const caption = document.createElement("span");
    caption.className = "dashboard-count-label";
    caption.textContent = label;
    tile.append(mark, number, caption);
    tile.addEventListener("click", () => callbacks.onOpenList(state));
    return tile;
  }

  function cardOf(threads: readonly ThreadSummary[], showState: boolean, now: number): HTMLElement {
    const card = createCard();
    card.append(...threads.map((t) => createThreadRow(rowDataOf(t, now), { showState, onSelect: () => callbacks.onOpenThread(t.id) })));
    return card;
  }

  return {
    element: page,
    render(threads) {
      const now = Date.now();
      const sorted = [...threads].sort(byUpdated);
      const waits = sorted.filter((t) => awaitsReply(t, me));
      waitingHeading.side.textContent = waits.length > 0 ? `${waits.length}件` : "";
      waitingBody.replaceChildren(waits.length > 0 ? cardOf(waits, false, now) : createNote("返事を待っているスレッドはありません。"));
      counts.replaceChildren(
        countTile("open", "chat", "開いている", threads.filter((t) => t.state === "open").length),
        countTile("closed", "archive", "閉じた", threads.filter((t) => t.state === "closed").length),
      );
      all.hidden = sorted.length === 0;
      recentBody.replaceChildren(sorted.length > 0 ? cardOf(sorted.slice(0, RECENT_COUNT), true, now) : createNote("スレッドはまだありません。"));
    },
  };
}
