import "./SegmentedControl.css";

export type SegmentedControl<K extends string> = {
  element: HTMLElement;
  setLabels: (labels: Record<K, string>) => void;
  select: (key: K) => void;
};

/** 同じ一覧の絞り込みを切り替える、横並びの選択。選んでいるものを塗りで示す。 */
export function createSegmentedControl<K extends string>(
  label: string,
  keys: readonly K[],
  onSelect: (key: K) => void,
): SegmentedControl<K> {
  const group = document.createElement("div");
  group.className = "segmented";
  group.setAttribute("role", "tablist");
  group.setAttribute("aria-label", label);
  const buttons = new Map<K, HTMLButtonElement>();
  for (const key of keys) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "segmented-item";
    button.setAttribute("role", "tab");
    button.addEventListener("click", () => onSelect(key));
    buttons.set(key, button);
    group.append(button);
  }
  return {
    element: group,
    setLabels(labels) {
      for (const [key, button] of buttons) button.textContent = labels[key];
    },
    select(key) {
      for (const [k, button] of buttons) button.setAttribute("aria-selected", String(k === key));
    },
  };
}
