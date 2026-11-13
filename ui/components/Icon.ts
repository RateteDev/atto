// アイコンはMeplyと同じTabler Iconsの取得済みSVGを使い、手書きしない。
// MeplyはViteのimport.meta.globで読むが、ここはBunで束ねるため、使う分だけを文字列として読み込む。
import arrowsMaximize from "../assets/icons/arrows-maximize.svg" with { type: "text" };
import alertOctagon from "../assets/icons/alert-octagon.svg" with { type: "text" };
import alertTriangle from "../assets/icons/alert-triangle.svg" with { type: "text" };
import check from "../assets/icons/check.svg" with { type: "text" };
import chevronRight from "../assets/icons/chevron-right.svg" with { type: "text" };
import copy from "../assets/icons/copy.svg" with { type: "text" };
import heart from "../assets/icons/heart.svg" with { type: "text" };
import infoCircle from "../assets/icons/info-circle.svg" with { type: "text" };
import messageCircle from "../assets/icons/message-circle.svg" with { type: "text" };
import playerPlay from "../assets/icons/player-play.svg" with { type: "text" };
import world from "../assets/icons/world.svg" with { type: "text" };
import x from "../assets/icons/x.svg" with { type: "text" };

const sources = {
  zoom: arrowsMaximize,
  caution: alertOctagon,
  warning: alertTriangle,
  check,
  next: chevronRight,
  copy,
  like: heart,
  note: infoCircle,
  reply: messageCircle,
  play: playerPlay,
  web: world,
  close: x,
} as const;

export type IconName = keyof typeof sources;

export function createIcon(name: IconName): SVGSVGElement {
  const parsed = new DOMParser().parseFromString(sources[name], "image/svg+xml");
  const svg = parsed.documentElement;
  if (!(svg instanceof SVGSVGElement)) throw new Error(`Invalid SVG asset: ${name}`);
  const icon = document.importNode(svg, true);
  icon.setAttribute("aria-hidden", "true");
  icon.setAttribute("focusable", "false");
  return icon;
}
