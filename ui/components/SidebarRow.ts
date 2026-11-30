import { createIcon, type IconName } from "./Icon";
import "./SidebarRow.css";

export function createSidebarRow(
  icon: IconName | HTMLElement,
  label: string,
  options: { navigation?: boolean; onSelect: () => void },
): HTMLElement {
  const row = document.createElement("div");
  row.className = "sidebar-row";
  const main = document.createElement("button");
  main.type = "button";
  main.className = "sidebar-row-main";
  main.dataset.navigation = String(options.navigation === true);
  const text = document.createElement("span");
  text.className = "sidebar-row-label";
  text.textContent = label;
  main.append(typeof icon === "string" ? createIcon(icon) : icon, text);
  main.addEventListener("click", options.onSelect);
  row.append(main);
  return row;
}
