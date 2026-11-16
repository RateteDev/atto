import "./styles/tokens.css";
import "./styles/global.css";
import { HttpError, onUnauthorized, request } from "./client/api";
import { closeFeed, connectFeed } from "./client/feed";
import { loadProfiles } from "./client/profiles";
import { resetRoute } from "./client/router";
import { applyTheme, onThemeChange, savedTheme } from "./themes";
import type { Me } from "./client/types";
import { type ChatScreen, createChatScreen } from "./pages/ChatScreen";
import { createLoginPage } from "./pages/LoginPage";
// テーマのCSSは部品のCSSの後に読み込み、同じ強さの指定ではテーマが勝つようにする。
import "./themes/game.css";
import "./themes/pixel.css";
import "./themes/x.css";

// ログイン状態はサーバーが置くHttpOnlyのCookieにあり、画面は持たない。
// Androidのアプリは、WebViewの名乗りにこの印を足す。パスキーでログインできるのはアプリだけである。
const inApp = navigator.userAgent.includes("ItoguchiAndroid");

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
(window as unknown as { itoguchiBack: () => boolean }).itoguchiBack = () => screen?.back() ?? false;

function showLogin(): void {
  screen?.dispose();
  screen = null;
  closeFeed();
  root.replaceChildren(createLoginPage(inApp, () => void restart()));
}

/** ログインやログアウトの後は、誰として開いているかを確かめ直して、新しいスレッドの画面から始める。 */
async function restart(): Promise<void> {
  resetRoute();
  await start();
}

async function start(): Promise<void> {
  let me: Me;
  try {
    me = await request<Me>("/api/me");
  } catch (e) {
    if (e instanceof HttpError && e.status === 401) return showLogin();
    throw e;
  }
  await loadProfiles();
  connectFeed();
  screen?.dispose();
  screen = createChatScreen(me, {
    onLogout: async () => {
      await request("/api/auth/logout", { method: "POST" });
      showLogin();
    },
  });
  root.replaceChildren(screen.element);
}

onUnauthorized(() => {
  if (screen) showLogin();
});
void start();
