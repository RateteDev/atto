import { haptic } from "../client/haptics";
import { type Period, PERIOD_LABEL, PERIODS, NO_FILTER, type ThreadFilter } from "../client/filter";
import { agentProfiles, createAvatar } from "../client/profiles";
import { sortTags, tagView } from "../client/tags";
import type { ThreadSummary } from "../client/types";
import { createIcon, type IconName } from "../components/Icon";
import { createPageHeader } from "../components/PageHeader";
import { createSettingsGroup } from "../components/SettingsGroup";
import "./ThreadFilterPage.css";

/** タグがこれより多いときだけ、名前で探す欄を置く。少ないうちは並びを見れば足りる。 */
const TAG_SEARCH_MIN = 7;

/**
 * 一覧を絞り込む条件を選ぶページ。一覧の上に重ねて開き、選ぶたびに一覧へ反映する。戻ると、選んだ条件が一覧の上に札で並ぶ。
 * 参加者とタグは、いまあるスレッドに出てくるものだけを並べ、選んでも何も残らない条件を出さない。
 */
export function createThreadFilterPage(
  threads: readonly ThreadSummary[],
  initial: ThreadFilter,
  callbacks: { onChange: (filter: ThreadFilter) => void; onBack: () => void },
): HTMLElement {
  const page = document.createElement("section");
  page.className = "filter-page";
  page.setAttribute("aria-label", "絞り込み");
  const header = createPageHeader("絞り込み", callbacks.onBack);
  const scroll = document.createElement("div");
  scroll.className = "filter-page-scroll";
  page.append(header.element, scroll);

  let filter = initial;
  const update = (next: ThreadFilter) => {
    filter = next;
    callbacks.onChange(filter);
    render();
  };
  const toggle = (list: readonly string[], item: string) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

  const authors = new Set(threads.flatMap((t) => t.authors));
  const agents = agentProfiles().filter((p) => authors.has(p.id)).sort((a, b) => a.name.localeCompare(b.name));
  const tags = sortTags(new Set(threads.flatMap((t) => t.tags)));

  const state = createSettingsGroup({ title: "状態" });
  const people = createSettingsGroup({ title: "参加者" });
  const tagGroup = createSettingsGroup({ title: "タグ" });
  const period = createSettingsGroup({ title: "更新" });
  const reset = createSettingsGroup({});
  let tagQuery = "";
  const tagSearch = document.createElement("input");
  tagSearch.type = "search";
  tagSearch.className = "filter-tag-search";
  tagSearch.placeholder = "タグを探す";
  tagSearch.setAttribute("aria-label", "タグを探す");
  tagSearch.addEventListener("input", () => {
    tagQuery = tagSearch.value.trim().toLowerCase();
    render();
  });
  if (tags.length >= TAG_SEARCH_MIN) tagGroup.element.querySelector(".settings-group-title")!.after(tagSearch);
  scroll.append(state.element, people.element, tagGroup.element, period.element, reset.element);

  /** 選ぶ行。頭にアイコンか顔を置き、選んでいれば右端に印を付ける。 */
  /** 最後に押した行。選ぶたびに全部の行を作り直すので、いま付いた印だけを弾ませるために覚える。 */
  let touched: string | null = null;
  function option(key: string, lead: IconName | HTMLElement, label: string, checked: boolean, role: "checkbox" | "radio", onSelect: () => void): HTMLElement {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "settings-row filter-option";
    row.setAttribute("role", role);
    row.setAttribute("aria-checked", String(checked));
    const text = document.createElement("span");
    text.className = "settings-row-label";
    text.textContent = label;
    row.append(typeof lead === "string" ? createIcon(lead) : lead, text);
    if (checked) {
      const mark = createIcon("check");
      mark.classList.add("filter-option-check");
      if (touched === key) mark.dataset.motion = "pop";
      row.append(mark);
    }
    row.addEventListener("click", () => {
      touched = key;
      haptic("tick");
      onSelect();
    });
    return row;
  }

  function render(): void {
    state.setRows([option("waiting", "waiting", "Waitingだけ", filter.waiting, "checkbox", () => update({ ...filter, waiting: !filter.waiting }))]);
    people.setRows(
      agents.map((p) => option(`participant:${p.id}`, createAvatar(p.id), p.name, filter.participants.includes(p.id), "checkbox", () => update({ ...filter, participants: toggle(filter.participants, p.id) }))),
    );
    const shown = tags.filter((tag) => !tagQuery || tag.toLowerCase().includes(tagQuery));
    tagGroup.setRows(
      shown.map((tag) => {
        const view = tagView(tag);
        return option(`tag:${tag}`, view.icon ?? "tag", view.label, filter.tags.includes(tag), "checkbox", () => update({ ...filter, tags: toggle(filter.tags, tag) }));
      }),
    );
    tagGroup.setNote(tags.length === 0 ? "タグの付いたスレッドはまだありません。" : shown.length === 0 ? "当てはまるタグはありません。" : "");
    period.setRows(PERIODS.map((p: Period) => option(`period:${p}`, "clock", PERIOD_LABEL[p], filter.period === p, "radio", () => update({ ...filter, period: p }))));
    const clear = document.createElement("button");
    clear.type = "button";
    clear.className = "settings-row";
    clear.dataset.danger = "true";
    const label = document.createElement("span");
    label.className = "settings-row-label";
    label.textContent = "条件をすべて外す";
    clear.append(createIcon("close"), label);
    clear.addEventListener("click", () => update(NO_FILTER));
    reset.setRows([clear]);
  }
  render();
  return page;
}
