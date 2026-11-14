import { createIcon } from "./Icon";
import { createSidebarRow } from "./SidebarRow";
import "./SidebarSection.css";

/** 区分の見出しと、実行状態を示す会話の行。見出しを押すと行を畳み、もう一度押すと開く。 */
export function createSidebarSection(
  title: string,
  conversations: readonly {
    title: string;
    running: boolean;
    onSelect: () => void;
    onContext?: (anchor: HTMLElement) => void;
  }[],
  fold: { collapsed: boolean; onToggle: (collapsed: boolean) => void },
): HTMLElement {
  const section = document.createElement("section");
  section.className = "sidebar-section";
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "sidebar-section-toggle";
  const heading = document.createElement("h2");
  heading.textContent = title;
  toggle.append(heading, createIcon("chevron"));
  const rows = document.createElement("div");
  rows.className = "sidebar-section-rows";
  for (const conversation of conversations) {
    const row = createSidebarRow("chat", conversation.title, {
      running: conversation.running,
      onSelect: conversation.onSelect,
    });
    conversation.onContext?.(
      row.querySelector<HTMLButtonElement>("button") ?? row,
    );
    rows.append(row);
  }
  function show(collapsed: boolean): void {
    toggle.setAttribute("aria-expanded", String(!collapsed));
    rows.hidden = collapsed;
  }
  show(fold.collapsed);
  toggle.addEventListener("click", () => {
    const collapsed = !rows.hidden;
    show(collapsed);
    fold.onToggle(collapsed);
  });
  section.append(toggle, rows);
  return section;
}
