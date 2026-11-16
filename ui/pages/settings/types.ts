/** 設定の1ページ。題はヘッダーに示し、elementはスクロール領域へ入れる。 */
export type SettingsScreen = {
  title: string;
  element: HTMLElement;
};

/** ページの中身を縦に並べる。グループやボタンの間隔は、並べる側のここが持つ。 */
export function createScreenBody(
  ...children: readonly HTMLElement[]
): HTMLElement {
  const body = document.createElement("div");
  body.className = "settings-screen";
  body.append(...children);
  return body;
}

export const KIND_LABEL = {
  browser: "所有者として書き込むブラウザ",
  agent: "エージェント",
  api_key: "APIキー",
} as const;

export const STALE_NOTE = "30日以上使われていません";
