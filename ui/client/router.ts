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
  const list = path.match(/^#\/threads(?:\?state=(open|archived))?$/);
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

type Entry = { overList: true } | null;

const LIST_PATH = pathOf({ view: "list", state: "open" });
const isOverList = () => (history.state as Entry)?.overList === true;
const sameThreadAs = (route: Route, current: Route) => route.view === "thread" && current.view === "thread" && current.id === route.id;

function write(path: string, entry: Entry, push: boolean): void {
  if (push) history.pushState(entry, "", location.pathname + path);
  else history.replaceState(entry, "", location.pathname + path);
}

export function go(route: Route, { replace = false } = {}): void {
  const path = pathOf(route);
  const current = currentRoute();
  if (memoryRouter) memoryPath = path;
  else if (replace || sameThreadAs(route, current)) write(path, history.state as Entry, false);
  else if (location.hash !== path) write(path, route.view === "thread" && current.view === "list" ? { overList: true } : null, true);
  listener();
}

export function openOverList(route: Route): void {
  const current = currentRoute();
  if (memoryRouter || sameThreadAs(route, current) || current.view === "list") return go(route);
  if (current.view === "thread" && isOverList()) write(pathOf(route), { overList: true }, false);
  else {
    write(LIST_PATH, null, false);
    write(pathOf(route), { overList: true }, true);
  }
  listener();
}

export function settle(route: Route): void {
  const path = pathOf(route);
  if (memoryRouter) memoryPath = path;
  else write(path, history.state as Entry, false);
}

if (!memoryRouter) {
  if (currentRoute().view === "thread" && !isOverList()) {
    const path = location.hash;
    write(LIST_PATH, null, false);
    write(path, { overList: true }, true);
  }
  window.addEventListener("hashchange", () => listener());
}

/** 遷移を受け取る画面は1つだけで、作り直した画面が前の画面の受け取りを置き換える。 */
export function onRouteChange(handler: () => void): void {
  listener = handler;
}
