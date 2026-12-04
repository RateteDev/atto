import { haptic } from "../client/haptics";
import "./SegmentedControl.css";

export type SegmentedControl<K extends string> = {
  element: HTMLElement;
  setLabels: (labels: Record<K, string>) => void;
  select: (key: K) => void;
};

/** 同じ一覧の絞り込みを切り替える、横並びの選択。選んでいるものを塗りで示し、切り替えると塗りが選んだ先へ滑る。 */
export function createSegmentedControl<K extends string>(
  label: string,
  keys: readonly K[],
  onSelect: (key: K) => void,
): SegmentedControl<K> {
  const group = document.createElement("div");
  group.className = "segmented";
  group.setAttribute("role", "tablist");
  group.setAttribute("aria-label", label);
  // 塗りは1枚を全体に置き、選んだ位置まで動かす。幅と位置はCSSが個数と番号から決める。
  group.style.setProperty("--segment-count", String(keys.length));
  const buttons = new Map<K, HTMLButtonElement>();
  for (const key of keys) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "segmented-item";
    button.setAttribute("role", "tab");
    button.addEventListener("click", () => {
      if (button.getAttribute("aria-selected") !== "true") haptic("tick");
      onSelect(key);
    });
    buttons.set(key, button);
    group.append(button);
  }
  return {
    element: group,
    setLabels(labels) {
      for (const [key, button] of buttons) button.textContent = labels[key];
    },
    select(key) {
      group.style.setProperty("--segment-index", String(keys.indexOf(key)));
      for (const [k, button] of buttons) button.setAttribute("aria-selected", String(k === key));
    },
  };
}
