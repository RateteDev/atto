import { createIcon, type IconName } from "./Icon";
import "./SettingsRow.css";

/**
 * 行の種類。navigate は押すと別のページへ進む行で、右端に `>` を添える。
 * action は押すとその場で操作が始まる行、danger は取り消せない操作の行で赤く示す。
 */
export type SettingsRowKind = "navigate" | "action" | "danger";

export type SettingsRowDefinition = {
  kind: SettingsRowKind;
  /** 最上位の一覧の行だけが持つ。下位ページの行は文字だけで並べる。 */
  icon?: IconName;
  label: string;
  /** 題の下に添える補助。並べた行の高さをそろえるため1行に収め、はみ出しは省く。 */
  description?: string;
  /** 右端に添える現在の値。 */
  value?: string;
};

export type SettingsRow = {
  element: HTMLElement;
  setLabel: (label: string) => void;
  setValue: (value: string) => void;
};

function build(
  row: HTMLElement,
  icon: IconName | undefined,
  label: string,
  description: string | undefined,
  value: string | undefined,
  chevron: boolean,
): SettingsRow {
  row.className = "settings-row";
  if (icon) row.append(createIcon(icon));
  const labelText = document.createElement("span");
  labelText.className = "settings-row-label";
  labelText.textContent = label;
  const valueText = document.createElement("span");
  valueText.className = "settings-row-value";
  valueText.textContent = value ?? "";
  if (description === undefined) row.append(labelText, valueText);
  else {
    const descriptionText = document.createElement("span");
    descriptionText.className = "settings-row-description";
    descriptionText.textContent = description;
    const text = document.createElement("span");
    text.className = "settings-row-text";
    text.append(labelText, descriptionText);
    row.append(text, valueText);
  }
  if (chevron) {
    const next = createIcon("next");
    next.classList.add("settings-row-chevron");
    row.append(next);
  }
  return {
    element: row,
    setLabel(text) {
      labelText.textContent = text;
    },
    setValue(text) {
      valueText.textContent = text;
    },
  };
}

/** 設定の1行。見た目はChatGPTの設定の行で、押したときの動作は呼び出し側が決める。 */
export function createSettingsRow(
  definition: SettingsRowDefinition,
  onSelect: () => void,
): SettingsRow {
  const button = document.createElement("button");
  button.type = "button";
  const row = build(
    button,
    definition.icon,
    definition.label,
    definition.description,
    definition.value,
    definition.kind === "navigate",
  );
  if (definition.kind === "danger") button.dataset.danger = "true";
  button.addEventListener("click", onSelect);
  return row;
}

/** 現在の状態を示すだけの行。押せず、`>` も付かない。 */
export function createSettingsInfoRow(definition: {
  label: string;
  value?: string;
}): SettingsRow {
  return build(
    document.createElement("div"),
    undefined,
    definition.label,
    undefined,
    definition.value,
    false,
  );
}
