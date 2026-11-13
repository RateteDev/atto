import { createIcon, type IconName } from "./Icon";
import "./IconButton.css";

export function createIconButton(
  icon: IconName,
  label: string,
  className = "",
): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `icon-button ${className}`;
  button.setAttribute("aria-label", label);
  button.title = label;
  button.append(createIcon(icon));
  return button;
}
