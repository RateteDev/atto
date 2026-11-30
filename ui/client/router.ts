import type { ThreadState } from "./types";

// 画面の遷移。普段はURLの#で、Artifactのように#を使えない場所ではメモリ上で持つ。
const hooks = window as unknown as { __ITOGUCHI_MEMORY_ROUTER__?: boolean };
export const memoryRouter = Boolean(hooks.__ITOGUCHI_MEMORY_ROUTER__);

export type Route =
  | { view: "list"; state: ThreadState }
  | { view: "new" }
  | { view: "thread"; id: string; seq?: number };

let memoryPath = "#/";
let listener: () => void = () => {};

export const currentRoute = (): Route => routeOf(memoryRouter ? memoryPath : location.hash);

export function routeOf(path: string): Route {
  const thread = path.match(/^#\/t\/([\w]+)(?:\?seq=(\d+))?/);
  if (thread) return { view: "thread", id: thread[1]!, ...(thread[2] ? { seq: Number(thread[2]) } : {}) };
  if (path === "#/new") return { view: "new" };
  const list = path.match(/^#\/threads(?:\?state=(open|closed))?$/);
  return { view: "list", state: (list?.[1] as ThreadState | undefined) ?? "open" };
}

export function pathOf(route: Route): string {
  switch (route.view) {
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
  const current = currentRoute();
  const sameThread = route.view === "thread" && current.view === "thread" && current.id === route.id;
  if (memoryRouter) {
    memoryPath = path;
    listener();
  } else if (replace || sameThread) {
    history.replaceState(null, "", location.pathname + path);
    listener();
  } else if (location.hash === path) listener();
  else location.hash = path;
}

export function settle(route: Route): void {
  const path = pathOf(route);
  if (memoryRouter) memoryPath = path;
  else history.replaceState(null, "", location.pathname + path);
}

if (!memoryRouter) window.addEventListener("hashchange", () => listener());

/** 遷移を受け取る画面は1つだけで、作り直した画面が前の画面の受け取りを置き換える。 */
export function onRouteChange(handler: () => void): void {
  listener = handler;
}
