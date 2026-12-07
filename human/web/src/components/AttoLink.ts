import { firstCharacter } from "@atto/shared/thread-icon";
import { call } from "../client/api";
import { go, type Route, routeOf } from "../client/router";
import type { ThreadPage } from "../client/types";
import "./AttoLink.css";
import { createThreadIcon } from "./ThreadIcon";

type ThreadRoute = Extract<Route, { view: "thread" }>;
type Resolved = { title: string; icon: string };

const resolved = new Map<string, Promise<Resolved>>();

export function attoRouteOf(href: string): ThreadRoute | null {
  let url: URL;
  try {
    url = new URL(href, location.href);
  } catch {
    return null;
  }
  if (url.origin !== location.origin || url.pathname !== location.pathname || !url.hash.startsWith("#/t/")) return null;
  const route = routeOf(url.hash);
  return route.view === "thread" ? route : null;
}

function resolve(id: string, titleOf: (page: ThreadPage) => string): Promise<Resolved> {
  let found = resolved.get(id);
  if (!found) {
    found = call<ThreadPage>(`/api/threads/${id}?after=0&limit=1`).then((page) => {
      const title = titleOf(page);
      return { title, icon: page.thread.icon ?? firstCharacter(title) };
    });
    found.catch(() => resolved.delete(id));
    resolved.set(id, found);
  }
  return found;
}

export function createAttoLink(href: string, route: ThreadRoute, titleOf: (page: ThreadPage) => string): HTMLAnchorElement {
  const a = document.createElement("a");
  a.href = href;
  a.textContent = href;
  a.addEventListener("click", (e) => {
    e.preventDefault();
    go(route);
  });
  resolve(route.id, titleOf)
    .then((r) => {
      const label = route.seq === undefined ? r.title : `${r.title} #${route.seq}`;
      a.className = "atto-link";
      a.title = label;
      a.setAttribute("aria-label", label);
      const title = document.createElement("span");
      title.className = "atto-link-title";
      title.textContent = r.title;
      const parts: Node[] = [createThreadIcon(route.id, r.icon), title];
      if (route.seq !== undefined) {
        const seq = document.createElement("span");
        seq.className = "atto-link-seq";
        seq.textContent = `#${route.seq}`;
        parts.push(seq);
      }
      a.replaceChildren(...parts);
    })
    .catch((e: unknown) => console.warn("atto link unresolved", href, e));
  return a;
}
