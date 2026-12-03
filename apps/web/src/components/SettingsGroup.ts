import "./SettingsGroup.css";

export type SettingsGroup = {
  element: HTMLElement;
  /** カードの下に添える補足。空にすると描画しない。errorは操作の失敗など、赤く示す知らせ。 */
  setNote: (note: string, tone?: "default" | "error") => void;
  /** カードの行を差し替える。空にするとカードを描画しない。 */
  setRows: (rows: readonly HTMLElement[]) => void;
};

/**
 * 設定の行をまとめたカード。titleはカードの上に置く見出し。
 * 見出し・カード・補足は中身があるときだけ描画し、何も無いグループ自体も描画しない。
 */
export function createSettingsGroup(definition: {
  title?: string;
  rows?: readonly HTMLElement[];
  note?: string;
}): SettingsGroup {
  const group = document.createElement("section");
  group.className = "settings-group";
  const card = document.createElement("div");
  card.className = "settings-group-card";
  const footnote = document.createElement("p");
  footnote.className = "settings-group-note";
  let heading: HTMLElement | null = null;
  if (definition.title !== undefined) {
    heading = document.createElement("h2");
    heading.className = "settings-group-title";
    heading.textContent = definition.title;
  }

  function show(element: HTMLElement, visible: boolean): void {
    if (visible === (element.parentElement === group)) return;
    if (!visible) element.remove();
    // 見出し・カード・補足の順を保つため、補足より前へ入れる。
    else if (element === footnote) group.append(element);
    else group.insertBefore(element, footnote.parentElement ? footnote : null);
    group.hidden = group.childElementCount === 0;
  }

  const api: SettingsGroup = {
    element: group,
    setNote(note, tone = "default") {
      footnote.textContent = note;
      footnote.dataset.tone = tone;
      show(footnote, note !== "");
    },
    setRows(rows) {
      card.replaceChildren(...rows);
      show(card, rows.length > 0);
    },
  };
  if (heading) group.append(heading);
  api.setRows(definition.rows ?? []);
  api.setNote(definition.note ?? "");
  group.hidden = group.childElementCount === 0;
  return api;
}
