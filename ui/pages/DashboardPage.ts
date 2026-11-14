import { byUpdated, markOf, rowDataOf, STATE_LABEL } from "../client/overview";
import type { ThreadState, ThreadSummary } from "../client/types";
import { createIcon, type IconName } from "../components/Icon";
import { createThreadRow } from "../components/ThreadRow";
import "./DashboardPage.css";

/** 最近のスレッドに並べる数。全部は一覧で見る。 */
const RECENT_COUNT = 10;

export type DashboardPage = {
  element: HTMLElement;
  render: (threads: readonly ThreadSummary[]) => void;
};

/** 節の見出し。左にアイコンと題、右にその先の画面へのリンクを置く。 */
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

/**
 * 起動して最初に開く画面。上にOpen・Closedの一覧への入口、その下に更新の新しい順のスレッドを並べる。
 * 返事待ちは別の節に分けず、行の印で示す。ログインの承認待ちは見出しの通知から開く。
 */
export function createDashboardPage(
  me: string,
  callbacks: {
    onOpenThread: (id: string) => void;
    onOpenList: (state: ThreadState) => void;
  },
): DashboardPage {
  const page = document.createElement("div");
  page.className = "dashboard";

  const entries = document.createElement("div");
  entries.className = "dashboard-counts";
  entries.append(stateTile("open", "chat"), stateTile("closed", "archive"));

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

  page.append(entries, recent);

  /** Open・Closedの一覧への入口。件数は増えると読むのが煩わしいので出さない。 */
  function stateTile(state: ThreadState, icon: IconName): HTMLElement {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "dashboard-count";
    tile.dataset.state = state;
    tile.setAttribute("aria-label", `${STATE_LABEL[state]}のスレッドを一覧で開く`);
    const mark = document.createElement("span");
    mark.className = "dashboard-count-icon";
    mark.append(createIcon(icon));
    const caption = document.createElement("span");
    caption.className = "dashboard-count-label";
    caption.textContent = STATE_LABEL[state];
    const chevron = createIcon("next");
    chevron.classList.add("dashboard-count-chevron");
    tile.append(mark, caption, chevron);
    tile.addEventListener("click", () => callbacks.onOpenList(state));
    return tile;
  }

  return {
    element: page,
    render(threads) {
      const now = Date.now();
      const recentThreads = [...threads].sort(byUpdated).slice(0, RECENT_COUNT);
      all.hidden = recentThreads.length === 0;
      if (recentThreads.length === 0) {
        recentBody.replaceChildren(createNote("スレッドはまだありません。"));
        return;
      }
      const card = createCard();
      card.append(...recentThreads.map((t) => createThreadRow(rowDataOf(t, now), { mark: markOf(t, me), onSelect: () => callbacks.onOpenThread(t.id) })));
      recentBody.replaceChildren(card);
    },
  };
}
