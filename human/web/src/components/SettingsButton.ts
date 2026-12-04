import "./SettingsButton.css";

/** カードの外に置く、幅いっぱいの決定のボタン。 */
export function createSettingsButton(
  label: string,
  onClick: () => void,
): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "settings-button pressable";
  button.textContent = label;
  button.addEventListener("click", onClick);
  return button;
}
