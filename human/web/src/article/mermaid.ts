import type { Mermaid } from "mermaid";
import { createIcon } from "../components/Icon";
import type { ZoomTarget } from "./figures";

let loading: Promise<Mermaid> | null = null;
let sequence = 0;

const load = () => (loading ??= import("mermaid").then((module) => module.default));

function resolvedColor(token: string): string {
  const probe = document.createElement("span");
  probe.style.color = `var(${token})`;
  document.body.append(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color;
}

function themeVariables(): Record<string, string> {
  const text = resolvedColor("--color-text");
  const muted = resolvedColor("--color-muted");
  const accent = resolvedColor("--color-accent");
  const surface = resolvedColor("--color-code-block");
  const background = resolvedColor("--color-background");
  return {
    darkMode: "true",
    background,
    fontFamily: getComputedStyle(document.body).fontFamily,
    primaryColor: surface,
    primaryTextColor: text,
    primaryBorderColor: accent,
    secondaryColor: surface,
    tertiaryColor: background,
    lineColor: muted,
    edgeLabelBackground: surface,
    textColor: text,
    actorBkg: surface,
    actorBorder: accent,
    actorTextColor: text,
    signalColor: muted,
    signalTextColor: text,
    noteBkgColor: surface,
    noteTextColor: text,
    noteBorderColor: muted,
  };
}

function toggleButton(wrapper: HTMLElement): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "code-view pressable";
  const show = (view: "diagram" | "code") => {
    wrapper.dataset.view = view;
    const label = view === "diagram" ? "コードを表示" : "図を表示";
    button.setAttribute("aria-label", label);
    button.title = label;
    button.replaceChildren(createIcon(view === "diagram" ? "code" : "diagram"));
  };
  button.addEventListener("click", () => show(wrapper.dataset.view === "diagram" ? "code" : "diagram"));
  show("diagram");
  return button;
}

async function draw(wrapper: HTMLElement, source: string, zoom: (target: ZoomTarget) => void): Promise<void> {
  const mermaid = await load();
  mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: "base", themeVariables: themeVariables() });
  const { svg } = await mermaid.render(`mermaid-${++sequence}`, source);
  const figure = document.createElement("div");
  figure.className = "mermaid-diagram";
  figure.innerHTML = svg;
  const markup = figure.querySelector("svg");
  if (!markup) throw new Error("mermaid returned no svg");
  const expand = document.createElement("button");
  expand.type = "button";
  expand.className = "figure-zoom pressable";
  expand.setAttribute("aria-label", "拡大して見る");
  expand.title = "拡大して見る";
  expand.append(createIcon("zoom"));
  figure.append(expand);
  figure.addEventListener("click", () => zoom({ kind: "svg", markup }));
  wrapper.querySelector(":scope > pre")?.before(figure);
  wrapper.querySelector(":scope > .code-block-header > .code-actions")?.prepend(toggleButton(wrapper));
}

export function enhanceMermaid(root: HTMLElement, zoom: (target: ZoomTarget) => void): void {
  for (const wrapper of root.querySelectorAll<HTMLElement>('.code-block-wrapper[data-language="mermaid"]')) {
    if (wrapper.closest(".code-group")) continue;
    const source = wrapper.querySelector(":scope > pre")?.textContent ?? "";
    if (!source.trim()) continue;
    draw(wrapper, source, zoom).catch((error) => console.warn("mermaid render failed", error));
  }
}
