// 画面のテーマ。標準の値は styles/tokens.css が、ほかのテーマの値と専用の見た目は themes/<名前>.css が持つ。
// テーマのCSSは、部品のCSSより後に効くよう main.ts が最後に読み込む。
// ここは選んだ名前を <html data-theme> に付けて端末に覚えさせ、テーマが持つ演出を始めたり止めたりする。
import { startGameEffects } from "./game";
import { startGame2Effects } from "./game2";
import { startPixelEffects } from "./pixel";

export type ThemeId = "default" | "game" | "game2" | "pixel";

type Theme = {
  id: ThemeId;
  label: string;
  /** 端末に無い字体を使うテーマが読み込むスタイルシートのURL。 */
  fonts?: string;
  /** CSSだけでは作れない演出を始め、止める関数を返す。 */
  start?: () => () => void;
};

export const THEMES: readonly Theme[] = [
  { id: "default", label: "標準" },
  {
    id: "game",
    label: "ゲーム",
    fonts: "https://fonts.googleapis.com/css2?family=Chakra+Petch:ital,wght@0,500;0,600;0,700;1,600;1,700&display=swap",
    start: startGameEffects,
  },
  {
    id: "game2",
    label: "ゲーム2",
    fonts: "https://fonts.googleapis.com/css2?family=Chakra+Petch:ital,wght@0,500;0,600;0,700;1,600;1,700&display=swap",
    start: startGame2Effects,
  },
  { id: "pixel", label: "ドット", fonts: "https://fonts.googleapis.com/css2?family=DotGothic16&family=Pixelify+Sans:wght@500;700&display=swap", start: startPixelEffects },
];

// public/index.html は、描く前にこの名前で読んで data-theme を付ける。
const STORAGE_KEY = "itoguchi-theme";
const listeners = new Set<() => void>();
let stop: (() => void) | undefined;

/** 端末に覚えさせたテーマ。保存を読めない場所（埋め込みの枠など）では標準にする。 */
export function savedTheme(): ThemeId {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return THEMES.find((theme) => theme.id === saved)?.id ?? "default";
  } catch {
    return "default";
  }
}

export function currentTheme(): ThemeId {
  const applied = document.documentElement.dataset.theme;
  return THEMES.find((theme) => theme.id === applied)?.id ?? "default";
}

/** テーマの字体を読み込む。同じスタイルシートは1度だけ足す。 */
export function loadThemeFonts(id: ThemeId): void {
  const href = THEMES.find((theme) => theme.id === id)?.fonts;
  if (!href || document.querySelector(`link[href="${href}"]`)) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = href;
  document.head.append(link);
}

export function applyTheme(id: ThemeId): void {
  stop?.();
  document.documentElement.dataset.theme = id;
  loadThemeFonts(id);
  stop = THEMES.find((theme) => theme.id === id)?.start?.();
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // 保存できない場所では、開いている間だけ切り替える。
  }
  for (const listener of listeners) listener();
}

export function onThemeChange(listener: () => void): void {
  listeners.add(listener);
}
