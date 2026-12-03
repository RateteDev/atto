import "./styles/tokens.css";
import "./styles/global.css";
import { HttpError, onUnauthorized, request } from "./client/api";
import { closeFeed, connectFeed } from "./client/feed";
import { routeOf } from "./client/router";
import { loadProfiles } from "./client/profiles";
import { registerForPush } from "./client/push";
import { applyTheme, onThemeChange, savedTheme } from "./themes";
import type { Me } from "./client/types";
import { type ChatScreen, createChatScreen } from "./pages/ChatScreen";
import { createUnauthorizedPage } from "./pages/UnauthorizedPage";
// テーマのCSSは部品のCSSの後に読み込み、同じ強さの指定ではテーマが勝つようにする。
import "./themes/game.css";
import "./themes/game2.css";
import "./themes/pixel.css";

// 所有者のキーはアプリが焼き込んだCookieにあり、画面は持たない。

// ブラウザの上の帯を画面の地と同じ色にする。色の正本は画面の色の定義なので、HTMLに値を書かずにここで読んで渡す。
const themeColor = document.createElement("meta");
themeColor.name = "theme-color";
document.head.append(themeColor);
const paintThemeColor = () => {
  themeColor.content = getComputedStyle(document.documentElement).getPropertyValue("--color-background").trim();
};
applyTheme(savedTheme());
paintThemeColor();
onThemeChange(paintThemeColor);
const app = document.getElementById("app");
if (!app) throw new Error("Application root is missing");
const root = app;
let screen: ChatScreen | null = null;

// アプリの戻る操作は、まず画面に重ねたもの（メニュー・サイドバー・検索・設定など）を閉じさせる。
const hooks = window as unknown as { itoguchiBack: () => boolean; itoguchiOpen: (hash: string) => void };
hooks.itoguchiBack = () => screen?.back() ?? false;
hooks.itoguchiOpen = (hash) => screen?.open(routeOf(hash));

function showUnauthorized(): void {
  screen?.dispose();
  screen = null;
  closeFeed();
  root.replaceChildren(createUnauthorizedPage());
}

async function start(): Promise<void> {
  let me: Me;
  try {
    me = await request<Me>("/api/me");
  } catch (e) {
    if (e instanceof HttpError && e.status === 401) return showUnauthorized();
    throw e;
  }
  await loadProfiles();
  connectFeed();
  registerForPush();
  screen?.dispose();
  screen = createChatScreen(me);
  root.replaceChildren(screen.element);
}

onUnauthorized(() => {
  if (screen) showUnauthorized();
});
void start();
