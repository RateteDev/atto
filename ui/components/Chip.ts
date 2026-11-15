import { createIcon, type IconName } from "./Icon";
import "./Chip.css";

/**
 * タグや絞り込みの条件を示す小さな札。押すと onSelect を呼ぶ。
 * removable の札は、選んでいる条件として差し色で塗り、右端の×で押すと外れることを示す。
 */
export function createChip(options: {
  label: string;
  icon?: IconName | null;
  removable?: boolean;
  /** 読み上げに渡す、押したときに起きること。 */
  ariaLabel: string;
  onSelect: () => void;
}): HTMLButtonElement {
  const chip = document.createElement("button");
  chip.type = "button";
  chip.className = "chip pressable";
  chip.dataset.removable = String(options.removable === true);
  chip.setAttribute("aria-label", options.ariaLabel);
  if (options.icon) chip.append(createIcon(options.icon));
  const label = document.createElement("span");
  label.className = "chip-label";
  label.textContent = options.label;
  chip.append(label);
  if (options.removable) {
    const remove = createIcon("close");
    remove.classList.add("chip-remove");
    chip.append(remove);
  }
  chip.addEventListener("click", options.onSelect);
  return chip;
}
