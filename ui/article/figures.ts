import { createIcon } from "../components/Icon";

export type ZoomTarget =
  | { kind: "image"; source: string; alt: string }
  | { kind: "svg"; markup: SVGSVGElement };

/** 比率は属性で渡されるため、画像が届く前から場所を確保できるようCSSの値へ移す。 */
function applyRatios(root: HTMLElement): void {
  for (const media of root.querySelectorAll<HTMLElement>(
    "[data-ratio-width][data-ratio-height]",
  )) {
    media.style.aspectRatio = `${media.dataset.ratioWidth} / ${media.dataset.ratioHeight}`;
  }
}

/** `zoom` の指定がある図に、拡大して見る操作を足す。 */
export function enhanceFigures(
  root: HTMLElement,
  zoom: (target: ZoomTarget) => void,
): void {
  applyRatios(root);
  for (const figure of root.querySelectorAll<HTMLElement>(
    "figure[data-zoom]",
  )) {
    const image = figure.querySelector<HTMLImageElement>(":scope > img");
    const svg = figure.querySelector<SVGSVGElement>(
      ":scope .svg-figure-stage > svg",
    );
    if (!image && !svg) continue;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "figure-zoom";
    button.setAttribute("aria-label", "拡大して見る");
    button.title = "拡大して見る";
    button.append(createIcon("zoom"));
    button.addEventListener("click", () => {
      if (image)
        zoom({
          kind: "image",
          source: image.currentSrc || image.src,
          alt: image.alt,
        });
      else if (svg) zoom({ kind: "svg", markup: svg });
    });
    figure.append(button);
  }
}
