/** 動きの名前。見た目は styles/global.css の data-motion が持つ。 */
export type Motion = "rise" | "fade" | "pop" | "forward" | "back" | "shake" | "flash";

/** 出ていく動きがanimationendを出さなかったときに、出終えたとみなすまでの時間。 */
const LEAVE_FALLBACK_MILLISECONDS = 400;

/** 要素に動きを流す。同じ要素で流し直すときも、頭から流れるようにする。 */
export function play(element: HTMLElement, motion: Motion): void {
  delete element.dataset.motion;
  // 属性を外した状態を一度計算させないと、同じ名前の動きは流れ直さない。
  void element.offsetWidth;
  element.dataset.motion = motion;
}

/** 要素を右へ送り出してから取り除く。出ていく間は操作を受けない。 */
export function leave(element: HTMLElement): void {
  element.inert = true;
  element.dataset.motion = "leave";
  // 動きを減らす設定などで動きが流れないときは、待たずに取り除く。
  if (getComputedStyle(element).animationName === "none") {
    element.remove();
    return;
  }
  const timer = window.setTimeout(() => element.remove(), LEAVE_FALLBACK_MILLISECONDS);
  element.addEventListener("animationend", (event) => {
    if (event.target !== element) return;
    window.clearTimeout(timer);
    element.remove();
  });
}
