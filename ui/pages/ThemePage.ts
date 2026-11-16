import { haptic } from "../client/haptics";
import { applyTheme, currentTheme, loadThemeFonts, THEMES } from "../client/theme";
import { createIcon } from "../components/Icon";
import { createPageHeader } from "../components/PageHeader";
import "./ThemePage.css";

/** 見本に並べる色。差し色・@呼びかけ・所有者の吹き出し・面の順である。 */
const SWATCHES = ["accent", "mention", "bubble", "surface"] as const;

/**
 * テーマを選ぶページ。選択肢は、それぞれのテーマの色・字体・角の形で描いた札にし、選ぶとすぐ画面全体へ反映する。
 * 選んだテーマは端末ごとに覚える。
 */
export function createThemePage(callbacks: { onBack: () => void }): HTMLElement {
  const page = document.createElement("section");
  page.className = "theme-page";
  page.setAttribute("aria-label", "テーマ");
  const list = document.createElement("div");
  list.className = "theme-page-list";
  list.setAttribute("role", "radiogroup");
  list.setAttribute("aria-label", "テーマ");
  page.append(createPageHeader("テーマ", callbacks.onBack).element, list);

  const options = THEMES.map((theme) => {
    // 札を自分のテーマの字体で描くため、選ぶ前に読み込んでおく。
    loadThemeFonts(theme.id);
    const option = document.createElement("button");
    option.type = "button";
    option.className = "theme-option";
    option.dataset.theme = theme.id;
    option.setAttribute("role", "radio");
    const name = document.createElement("span");
    name.className = "theme-option-name";
    name.textContent = theme.label;
    const swatches = document.createElement("span");
    swatches.className = "theme-option-swatches";
    swatches.setAttribute("aria-hidden", "true");
    for (const swatch of SWATCHES) {
      const chip = document.createElement("span");
      chip.className = "theme-option-swatch";
      chip.dataset.swatch = swatch;
      swatches.append(chip);
    }
    const mark = createIcon("check");
    mark.classList.add("theme-option-check");
    option.append(name, swatches, mark);
    option.addEventListener("click", () => {
      if (currentTheme() === theme.id) return;
      haptic("tick");
      applyTheme(theme.id);
      render();
    });
    list.append(option);
    return { id: theme.id, option };
  });

  function render(): void {
    const current = currentTheme();
    for (const { id, option } of options) option.setAttribute("aria-checked", String(id === current));
  }
  render();
  return page;
}
