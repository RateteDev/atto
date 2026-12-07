import { dateTimeText } from "./format";
const SHARE_STYLE = `
html, body { height: auto; overflow: visible; }
html { background: var(--fill-background, var(--color-background)); }
body { margin: 0; background: none; color: var(--color-text); }
.share-backdrop { position: fixed; inset: 0; z-index: -1; pointer-events: none; }
.share-page { box-sizing: border-box; max-width: 48rem; margin: 0 auto; padding: 1.5rem 1rem 3rem; }
.share-page-head { margin: 0 0 1.5rem; }
.share-page-title { margin: 0; font-size: 1.375rem; line-height: 1.4; overflow-wrap: anywhere; }
.share-page-range { margin: 0.25rem 0 0; color: var(--color-text-tertiary); font-size: 0.875rem; }
.share-page .conversation { padding: 0; overflow: visible; }
.share-page .code-group .code-block-header { display: flex; }
.share-page .code-group .code-group-label { display: inline; }
.share-page .code-group .code-lang { display: none; }
`;

function stylesheets(): { css: string; links: string[] } {
  const parts: string[] = [];
  const links: string[] = [];
  for (const sheet of document.styleSheets) {
    if (sheet.href && new URL(sheet.href).origin !== location.origin) {
      links.push(sheet.href);
      continue;
    }
    for (const rule of sheet.cssRules) parts.push(rule.cssText);
  }
  return { css: parts.join("\n"), links };
}

async function dataUrlOf(src: string): Promise<string> {
  const response = await fetch(src);
  if (!response.ok) throw new Error(`image cannot be read: ${src} (${response.status})`);
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function retag(el: HTMLElement, tag: string): HTMLElement {
  const next = document.createElement(tag);
  for (const { name, value } of el.attributes) if (name !== "href" && name !== "role" && name !== "tabindex" && name !== "target" && name !== "rel") next.setAttribute(name, value);
  next.append(...el.childNodes);
  el.replaceWith(next);
  return next;
}

async function staticCopy(post: HTMLElement): Promise<HTMLElement> {
  const copy = post.cloneNode(true) as HTMLElement;
  copy.removeAttribute("tabindex");
  delete copy.dataset.selected;
  delete copy.dataset.motion;
  copy.querySelector(".post-foot")?.remove();
  for (const block of copy.querySelectorAll<HTMLElement>(".code-group > .code-block-wrapper")) block.hidden = false;
  for (const wrapper of copy.querySelectorAll<HTMLElement>(".code-block-wrapper[data-folded]")) wrapper.dataset.folded = "false";
  for (const el of copy.querySelectorAll(".code-group-bar, button, iframe")) el.remove();
  for (const time of copy.querySelectorAll<HTMLTimeElement>("time[data-relative]")) {
    time.textContent = dateTimeText(Number(time.dataset.relative));
    time.removeAttribute("data-relative");
    time.removeAttribute("title");
  }
  for (const video of copy.querySelectorAll("video")) {
    const note = document.createElement("p");
    note.textContent = "［動画］";
    video.replaceWith(note);
  }
  for (const a of copy.querySelectorAll<HTMLAnchorElement>("a.atto-link, a[data-internal], a.attachment-link, a:not([href])")) retag(a, "span");
  for (const el of copy.querySelectorAll<HTMLElement>("[role=button], [tabindex]")) {
    el.removeAttribute("role");
    el.removeAttribute("tabindex");
  }
  await Promise.all(
    [...copy.querySelectorAll<HTMLImageElement>("img")].map(async (img) => {
      const src = img.getAttribute("src");
      if (!src || src.startsWith("data:")) return;
      img.src = await dataUrlOf(src);
    }),
  );
  return copy;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

export async function buildShareHtml(posts: readonly HTMLElement[], title: string, range: readonly [number, number]): Promise<string> {
  if (posts.length === 0) throw new Error("no posts are selected");
  const copies = await Promise.all(posts.map(staticCopy));
  const lead = copies[0]!;
  lead.dataset.continued = "false";
  const head = lead.querySelector<HTMLElement>(".post-head");
  if (head) head.hidden = false;
  const label = range[0] === range[1] ? `#${range[0]}` : `#${range[0]}〜#${range[1]}`;
  const theme = document.documentElement.dataset.theme;
  const { css, links } = stylesheets();
  const backdrop = document.querySelector<HTMLElement>("[data-theme-backdrop]");
  return `<!doctype html>
<html lang="ja"${theme ? ` data-theme="${escapeHtml(theme)}"` : ""}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} ${label}</title>
${links.map((href) => `<link rel="stylesheet" href="${escapeHtml(href)}">`).join("\n")}
<style>${css}</style>
<style>${SHARE_STYLE}</style>
</head>
<body>
${backdrop ? `<div class="share-backdrop" aria-hidden="true">${backdrop.outerHTML}</div>` : ""}
<main class="share-page">
<header class="share-page-head"><h1 class="share-page-title">${escapeHtml(title)}</h1><p class="share-page-range">${label}</p></header>
<div class="conversation"><div class="posts">${copies.map((c) => c.outerHTML).join("\n")}</div></div>
</main>
</body>
</html>
`;
}

export function saveHtml(fileName: string, html: string): void {
  const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
