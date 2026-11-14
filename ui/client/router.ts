// 画面の遷移。普段はURLの#で、Artifactのように#を使えない場所ではメモリ上で持つ。
// 遷移するのはスレッドと新しいスレッドの間だけで、サイドバー・検索・設定は画面の上に重ねて開く。
const hooks = window as unknown as { __ITOGUCHI_MEMORY_ROUTER__?: boolean };
export const memoryRouter = Boolean(hooks.__ITOGUCHI_MEMORY_ROUTER__);

export type Route = { view: "home" } | { view: "thread"; id: string; seq?: number };

let memoryPath = "#/";
let listener: () => void = () => {};

export function currentRoute(): Route {
  const m = (memoryRouter ? memoryPath : location.hash).match(/^#\/t\/([\w]+)(?:\?seq=(\d+))?/);
  return m ? { view: "thread", id: m[1]!, ...(m[2] ? { seq: Number(m[2]) } : {}) } : { view: "home" };
}

export const pathOf = (route: Route) => (route.view === "home" ? "#/" : `#/t/${route.id}${route.seq ? `?seq=${route.seq}` : ""}`);

export function go(route: Route, { replace = false } = {}): void {
  const path = pathOf(route);
  if (memoryRouter) {
    memoryPath = path;
    listener();
  } else if (replace) {
    history.replaceState(null, "", location.pathname + path);
    listener();
  } else if (location.hash === path) listener();
  else location.hash = path;
}

if (!memoryRouter) window.addEventListener("hashchange", () => listener());

/** 遷移を受け取る画面は1つだけで、作り直した画面が前の画面の受け取りを置き換える。 */
export function onRouteChange(handler: () => void): void {
  listener = handler;
}

/** ログインやログアウトの後は、新しいスレッドの画面から始める。 */
export function resetRoute(): void {
  if (memoryRouter) memoryPath = "#/";
  else history.replaceState(null, "", location.pathname + "#/");
}
