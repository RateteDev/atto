// 画面のテーマ。色や字体の値は styles/tokens.css と styles/themes.css が持ち、ここは選んだ名前を <html data-theme> に付けて端末に覚えさせる。

export type ThemeId = "default" | "game" | "pixel" | "x";

/** fonts は、端末に無い字体を使うテーマが読み込むスタイルシートのURL。 */
export const THEMES: readonly { id: ThemeId; label: string; fonts?: string }[] = [
  { id: "default", label: "標準" },
  { id: "game", label: "ゲーム", fonts: "https://fonts.googleapis.com/css2?family=Chakra+Petch:ital,wght@0,500;0,600;0,700;1,700&display=swap" },
  { id: "pixel", label: "ドット", fonts: "https://fonts.googleapis.com/css2?family=DotGothic16&display=swap" },
  { id: "x", label: "X" },
];

// public/index.html は、描く前にこの名前で読んで data-theme を付ける。
const STORAGE_KEY = "itoguchi-theme";
const listeners = new Set<() => void>();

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
  document.documentElement.dataset.theme = id;
  loadThemeFonts(id);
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
