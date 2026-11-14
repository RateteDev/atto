import type { ThreadState } from "./types";

// 画面の遷移。普段はURLの#で、Artifactのように#を使えない場所ではメモリ上で持つ。
// 遷移するのはダッシュボード・一覧・新しいスレッド・スレッドの間だけで、サイドバー・検索・設定は画面の上に重ねて開く。
const hooks = window as unknown as { __ITOGUCHI_MEMORY_ROUTER__?: boolean };
export const memoryRouter = Boolean(hooks.__ITOGUCHI_MEMORY_ROUTER__);

export type Route =
  | { view: "dashboard" }
  | { view: "list"; state: ThreadState }
  | { view: "new" }
  | { view: "thread"; id: string; seq?: number };

let memoryPath = "#/";
let listener: () => void = () => {};

export function currentRoute(): Route {
  const path = memoryRouter ? memoryPath : location.hash;
  const thread = path.match(/^#\/t\/([\w]+)(?:\?seq=(\d+))?/);
  if (thread) return { view: "thread", id: thread[1]!, ...(thread[2] ? { seq: Number(thread[2]) } : {}) };
  if (path === "#/new") return { view: "new" };
  const list = path.match(/^#\/threads(?:\?state=(open|closed))?$/);
  if (list) return { view: "list", state: (list[1] as ThreadState | undefined) ?? "open" };
  return { view: "dashboard" };
}

export function pathOf(route: Route): string {
  switch (route.view) {
    case "dashboard":
      return "#/";
    case "list":
      return route.state === "open" ? "#/threads" : `#/threads?state=${route.state}`;
    case "new":
      return "#/new";
    case "thread":
      return `#/t/${route.id}${route.seq ? `?seq=${route.seq}` : ""}`;
  }
}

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

/** ログインやログアウトの後は、ダッシュボードから始める。 */
export function resetRoute(): void {
  if (memoryRouter) memoryPath = "#/";
  else history.replaceState(null, "", location.pathname + "#/");
}
