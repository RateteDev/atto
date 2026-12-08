// アイコンはTabler Iconsの取得済みSVGを使い、手書きしない。
// Bunで束ねるため、使う分だけを文字列として読み込む。
import alertOctagon from "../assets/icons/alert-octagon.svg" with { type: "text" };
import alertTriangle from "../assets/icons/alert-triangle.svg" with { type: "text" };
import archive from "../assets/icons/archive.svg" with { type: "text" };
import arrowDown from "../assets/icons/arrow-down.svg" with { type: "text" };
import arrowLeft from "../assets/icons/arrow-left.svg" with { type: "text" };
import arrowUp from "../assets/icons/arrow-up.svg" with { type: "text" };
import arrowsMaximize from "../assets/icons/arrows-maximize.svg" with { type: "text" };
import brandGithub from "../assets/icons/brand-github.svg" with { type: "text" };
import camera from "../assets/icons/camera.svg" with { type: "text" };
import check from "../assets/icons/check.svg" with { type: "text" };
import chevronDown from "../assets/icons/chevron-down.svg" with { type: "text" };
import chevronRight from "../assets/icons/chevron-right.svg" with { type: "text" };
import clipboardText from "../assets/icons/clipboard-text.svg" with { type: "text" };
import circleXFilled from "../assets/icons/circle-x-filled.svg" with { type: "text" };
import clock from "../assets/icons/clock.svg" with { type: "text" };
import code from "../assets/icons/code.svg" with { type: "text" };
import copy from "../assets/icons/copy.svg" with { type: "text" };
import dotsVertical from "../assets/icons/dots-vertical.svg" with { type: "text" };
import download from "../assets/icons/download.svg" with { type: "text" };
import fileGeneric from "../assets/icons/file.svg" with { type: "text" };
import fileText from "../assets/icons/file-text.svg" with { type: "text" };
import fileZip from "../assets/icons/file-zip.svg" with { type: "text" };
import filter from "../assets/icons/filter.svg" with { type: "text" };
import folder from "../assets/icons/folder.svg" with { type: "text" };
import heart from "../assets/icons/heart.svg" with { type: "text" };
import hourglass from "../assets/icons/hourglass.svg" with { type: "text" };
import infoCircle from "../assets/icons/info-circle.svg" with { type: "text" };
import key from "../assets/icons/key.svg" with { type: "text" };
import link from "../assets/icons/link.svg" with { type: "text" };
import list from "../assets/icons/list.svg" with { type: "text" };
import menu2 from "../assets/icons/menu-2.svg" with { type: "text" };
import messageDots from "../assets/icons/message-dots.svg" with { type: "text" };
import messageCircle from "../assets/icons/message-circle.svg" with { type: "text" };
import microphone from "../assets/icons/microphone.svg" with { type: "text" };
import palette from "../assets/icons/palette.svg" with { type: "text" };
import photo from "../assets/icons/photo.svg" with { type: "text" };
import playerPlay from "../assets/icons/player-play.svg" with { type: "text" };
import pencil from "../assets/icons/pencil.svg" with { type: "text" };
import plus from "../assets/icons/plus.svg" with { type: "text" };
import refresh from "../assets/icons/refresh.svg" with { type: "text" };
import robot from "../assets/icons/robot.svg" with { type: "text" };
import search from "../assets/icons/search.svg" with { type: "text" };
import settings from "../assets/icons/settings.svg" with { type: "text" };
import shieldLock from "../assets/icons/shield-lock.svg" with { type: "text" };
import sitemap from "../assets/icons/sitemap.svg" with { type: "text" };
import tag from "../assets/icons/tag.svg" with { type: "text" };
import textWrap from "../assets/icons/text-wrap.svg" with { type: "text" };
import textWrapDisabled from "../assets/icons/text-wrap-disabled.svg" with { type: "text" };
import trash from "../assets/icons/trash.svg" with { type: "text" };
import person from "../assets/icons/user.svg" with { type: "text" };
import userCircle from "../assets/icons/user-circle.svg" with { type: "text" };
import world from "../assets/icons/world.svg" with { type: "text" };
import x from "../assets/icons/x.svg" with { type: "text" };

const sources = {
  waiting: messageDots,
  robot,
  person,
  hourglass,
  clock,
  list,
  menu: menu2,
  send: arrowUp,
  down: arrowDown,
  back: arrowLeft,
  copy,
  code,
  diagram: sitemap,
  wrap: textWrap,
  noWrap: textWrapDisabled,
  edit: pencil,
  check,
  close: x,
  refresh,
  next: chevronRight,
  chevron: chevronDown,
  plus,
  moreVertical: dotsVertical,
  search,
  clear: circleXFilled,
  chat: messageCircle,
  photo,
  camera,
  file: fileText,
  clipboard: clipboardText,
  fileGeneric,
  fileZip,
  folder,
  download,
  archive,
  delete: trash,
  user: userCircle,
  web: world,
  note: infoCircle,
  warning: alertTriangle,
  caution: alertOctagon,
  zoom: arrowsMaximize,
  link,
  like: heart,
  reply: messageCircle,
  play: playerPlay,
  key,
  shield: shieldLock,
  settings,
  filter,
  tag,
  palette,
  microphone,
  github: brandGithub,
} as const;

export type IconName = keyof typeof sources;

export function createIcon(name: IconName): SVGSVGElement {
  const parsed = new DOMParser().parseFromString(sources[name], "image/svg+xml");
  const svg = parsed.documentElement;
  if (!(svg instanceof SVGSVGElement)) throw new Error(`Invalid SVG asset: ${name}`);
  const icon = document.importNode(svg, true);
  icon.classList.add("ui-icon");
  icon.setAttribute("aria-hidden", "true");
  icon.setAttribute("focusable", "false");
  return icon;
}
