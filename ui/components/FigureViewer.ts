import type { ZoomTarget } from "../article/figures";
import { createPageHeader } from "./PageHeader";
import "./FigureViewer.css";

const MIN_SCALE = 0.5;
const MAX_SCALE = 6;
const DOUBLE_TAP_MILLISECONDS = 300;
const DOUBLE_TAP_SCALE = 2.5;

export type FigureViewer = {
  element: HTMLDialogElement;
  open: (target: ZoomTarget) => void;
  close: () => void;
  isOpen: () => boolean;
};

type Point = { x: number; y: number };

/** 図や画像を画面いっぱいに開く。ピンチで拡大と縮小をし、拡大中はドラッグで動かし、ダブルタップで切り替える。 */
export function createFigureViewer(
  onVisibilityChange: () => void,
): FigureViewer {
  const dialog = document.createElement("dialog");
  dialog.className = "figure-viewer";
  dialog.setAttribute("aria-label", "拡大表示");
  const stage = document.createElement("div");
  stage.className = "figure-viewer-stage";
  const content = document.createElement("div");
  content.className = "figure-viewer-content";
  stage.append(content);
  // 添付を開くほかの画面と同じく、左に戻る・中央に名前・右に保存の見出しを置く。
  const header = createPageHeader("", () => dialog.close(), { icon: "download", label: "保存" });
  header.element.classList.add("figure-viewer-header");
  dialog.append(stage, header.element);

  let scale = 1;
  let x = 0;
  let y = 0;
  let lastTap = 0;
  const pointers = new Map<number, Point>();

  function apply(): void {
    content.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  }
  function reset(): void {
    scale = 1;
    x = 0;
    y = 0;
    apply();
  }
  const distance = () => {
    const [a, b] = [...pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };

  stage.addEventListener("pointerdown", (event) => {
    stage.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 1) {
      const now = event.timeStamp;
      if (now - lastTap < DOUBLE_TAP_MILLISECONDS) {
        if (scale !== 1) reset();
        else {
          scale = DOUBLE_TAP_SCALE;
          apply();
        }
      }
      lastTap = now;
    }
  });
  stage.addEventListener("pointermove", (event) => {
    const previous = pointers.get(event.pointerId);
    if (!previous) return;
    const before = distance();
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size >= 2 && before > 0) {
      scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, (scale * distance()) / before));
    } else if (scale > 1) {
      x += event.clientX - previous.x;
      y += event.clientY - previous.y;
    }
    if (scale <= 1) {
      x = 0;
      y = 0;
    }
    apply();
  });
  for (const end of ["pointerup", "pointercancel"] as const) {
    stage.addEventListener(end, (event) => {
      pointers.delete(event.pointerId);
    });
  }
  dialog.addEventListener("close", () => {
    content.replaceChildren();
    pointers.clear();
    reset();
    onVisibilityChange();
  });

  return {
    element: dialog,
    open(target) {
      header.setTitle(target.kind === "image" ? target.alt : "");
      header.setAction(target.kind === "image" ? (target.download ?? null) : null);
      if (target.kind === "image") {
        const image = document.createElement("img");
        image.src = target.source;
        image.alt = target.alt;
        content.replaceChildren(image);
      } else {
        content.replaceChildren(target.markup.cloneNode(true));
      }
      reset();
      dialog.showModal();
      onVisibilityChange();
    },
    close: () => dialog.close(),
    isOpen: () => dialog.open,
  };
}
