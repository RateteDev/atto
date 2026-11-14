import { createIcon, type IconName } from "./Icon";
import "./MenuItem.css";

export function createMenuItem(options: {
  /** 無ければ文字だけの行にする。 */
  icon?: IconName;
  /** アイコンの代わりに置く画像（モデルのロゴのdata URI）。 */
  image?: string;
  label: string;
  /** 選択中の行に添える印。 */
  checked?: boolean;
  danger?: boolean;
  nested?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "menu-item";
  button.setAttribute("role", "menuitem");
  button.dataset.danger = String(options.danger === true);
  const label = document.createElement("span");
  label.className = "menu-item-label";
  label.textContent = options.label;
  if (options.image) {
    const image = document.createElement("img");
    image.className = "menu-item-image";
    image.src = options.image;
    image.alt = "";
    button.append(image);
  } else if (options.icon) button.append(createIcon(options.icon));
  button.append(label);
  if (options.nested) button.append(createIcon("next"));
  if (options.checked) button.append(createIcon("check"));
  button.disabled = options.disabled === true;
  button.addEventListener("click", options.onSelect);
  return button;
}
