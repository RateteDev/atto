import { markOf, postRowDataOf } from "../client/overview";
import type { Post, ThreadSummary } from "../client/types";
import { createThreadRow } from "./ThreadRow";
import "./ArrivalBanner.css";

/** 知らせを出しておく時間。読み切れる長さにし、過ぎたら自分で引っ込む。 */
const STAY_MILLISECONDS = 6000;
/** 上へこれだけ払ったら、引っ込める。 */
const DISMISS_PIXELS = 24;

export type ArrivalBanner = {
  element: HTMLElement;
  /** スレッドの行を出す。前の知らせが出ていれば差し替える。押すとonOpenを呼んで引っ込む。 */
  show: (thread: ThreadSummary, post: Post, onOpen: () => void) => void;
  hide: () => void;
};

/**
 * ほかの参加者の発言が届いたことを知らせる、画面の上端から降りてくる行。一覧と同じスレッドの行を、浮かべた札に入れて見せる。
 * 押すとそのスレッドへ移り、上へ払うか時間が経つと引っ込む。
 * メニューやサイドバーのように画面を覆うものが開いている間は、その下に隠れて押せないので、閉じるまで待ってから出す。
 * 画面が見えていない間は時間を数えず、戻ってから読めるようにする。
 */
export function createArrivalBanner(me: string): ArrivalBanner {
  const banner = document.createElement("div");
  banner.className = "arrival-banner";
  banner.setAttribute("role", "status");
  banner.inert = true;
  let timer: number | undefined;
  let waiting: (() => void) | null = null;

  const covered = () => document.querySelector("dialog:modal") !== null;
  const ready = () => !covered() && document.visibilityState === "visible";

  function hide(): void {
    window.clearTimeout(timer);
    waiting = null;
    banner.style.translate = "";
    banner.dataset.visible = "false";
    banner.inert = true;
  }

  function reveal(): void {
    banner.dataset.visible = "true";
    banner.inert = false;
    window.clearTimeout(timer);
    timer = window.setTimeout(hide, STAY_MILLISECONDS);
  }

  function resume(): void {
    if (!waiting || !ready()) return;
    const next = waiting;
    waiting = null;
    next();
  }
  // dialogのcloseは親へ伝わらないので、伝わる前の段階で受ける。閉じ終えた後に確かめるため、1拍置く。
  document.addEventListener("close", () => window.setTimeout(resume), true);
  document.addEventListener("visibilitychange", resume);

  // 上へ払って引っ込める。指に付いて動かし、足りなければ元の位置へ戻す。
  let start: number | null = null;
  let moved = false;
  banner.addEventListener("pointerdown", (e) => {
    start = e.clientY;
    moved = false;
  });
  banner.addEventListener("pointermove", (e) => {
    if (start === null) return;
    const dy = Math.min(0, e.clientY - start);
    if (dy < -4) moved = true;
    if (!moved) return;
    banner.setPointerCapture(e.pointerId);
    banner.dataset.dragging = "true";
    banner.style.translate = `-50% ${dy}px`;
  });
  const release = (e: PointerEvent) => {
    if (start === null) return;
    const dy = e.clientY - start;
    start = null;
    delete banner.dataset.dragging;
    if (moved && dy < -DISMISS_PIXELS) hide();
    else banner.style.translate = "";
  };
  banner.addEventListener("pointerup", release);
  banner.addEventListener("pointercancel", release);

  return {
    element: banner,
    show(thread, post, onOpen) {
      const present = () => {
        const row = createThreadRow(postRowDataOf(thread, post), {
          mark: markOf(thread, me),
          onSelect: () => {
            // 払った指を離したときの押下では、移らない。
            if (moved) return;
            hide();
            onOpen();
          },
        });
        banner.replaceChildren(row);
        reveal();
      };
      if (ready()) present();
      else waiting = present;
    },
    hide,
  };
}
