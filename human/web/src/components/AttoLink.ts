import { call } from "../client/api";
import { createAvatar, displayName } from "../client/profiles";
import { go, type Route, routeOf } from "../client/router";
import type { Post, ThreadPage } from "../client/types";
import { createIcon } from "./Icon";
import "./AttoLink.css";

type ThreadRoute = Extract<Route, { view: "thread" }>;
type Resolved = { kind: "post"; author: string; seq: number } | { kind: "thread"; title: string };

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

function resolve(route: ThreadRoute, titleOf: (page: ThreadPage) => string): Promise<Resolved> {
  const key = `${route.id}:${route.seq ?? ""}`;
  let found = resolved.get(key);
  if (!found) {
    found =
      route.seq === undefined
        ? call<ThreadPage>(`/api/threads/${route.id}?after=0&limit=1`).then((page) => ({ kind: "thread", title: titleOf(page) }))
        : call<Post>(`/api/threads/${route.id}/posts/${route.seq}`).then((post) => ({ kind: "post", author: post.author, seq: post.seq }));
    found.catch(() => resolved.delete(key));
    resolved.set(key, found);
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
  resolve(route, titleOf)
    .then((r) => {
      a.className = "atto-link";
      a.title = href;
      if (r.kind === "post") {
        const name = document.createElement("span");
        name.className = "atto-link-name";
        name.textContent = displayName(r.author);
        const seq = document.createElement("span");
        seq.className = "atto-link-seq";
        seq.textContent = `#${r.seq}`;
        a.replaceChildren(createAvatar(r.author), name, seq);
      } else {
        const name = document.createElement("span");
        name.className = "atto-link-name";
        name.textContent = r.title;
        a.replaceChildren(createIcon("chat"), name);
      }
    })
    .catch((e: unknown) => console.warn("atto link unresolved", href, e));
  return a;
}
