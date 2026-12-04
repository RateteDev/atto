import { createIcon, type IconName } from "../components/Icon";

function prependIcon(target: Element, name: IconName, className: string): void {
  const icon = createIcon(name);
  icon.classList.add(className);
  target.prepend(icon);
}

/** 本文のHTMLが属性とクラスだけで示している部品に、アイコンを足す。 */
export function enhanceDecorations(root: HTMLElement): void {
  for (const callout of root.querySelectorAll<HTMLElement>(".callout")) {
    const label = callout.querySelector(":scope > .callout-label");
    if (!label) continue;
    const type = callout.classList.contains("warning")
      ? "warning"
      : callout.classList.contains("caution")
        ? "caution"
        : "note";
    prependIcon(label, type, "callout-icon");
  }
  for (const card of root.querySelectorAll<HTMLElement>(".url-card")) {
    if (card.dataset.iconState !== "available")
      prependIcon(card, "web", "url-card__favicon");
  }
  for (const like of root.querySelectorAll(".tweet-card__stat--like"))
    prependIcon(like, "like", "tweet-card__icon");
  for (const reply of root.querySelectorAll(".tweet-card__stat--reply"))
    prependIcon(reply, "reply", "tweet-card__icon");
  for (const video of root.querySelectorAll(".tweet-card__media-video")) {
    const icon = createIcon("play");
    icon.classList.add("tweet-card__play");
    video.append(icon);
  }
}
