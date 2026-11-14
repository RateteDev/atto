/** 長押しと判断するまでの時間。Androidの既定の長押しに合わせる。 */
const LONG_PRESS_MILLISECONDS = 400;
/** 指がこれだけ動いたら、長押しではなくスクロールとみなす。 */
const MOVE_TOLERANCE_PX = 10;

/**
 * 指の長押しと、マウスの右クリックで呼ぶ。押している間は要素を押下の見た目（data-pressing）にする。
 * 長押しで開いたあとに指を離して起きるclickは、要素の選択として扱わない。
 */
export function bindLongPress(anchor: HTMLElement, onLongPress: () => void): void {
  let suppressClick = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let origin = { x: 0, y: 0 };
  const cancel = () => {
    clearTimeout(timer);
    delete anchor.dataset.pressing;
  };
  anchor.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    suppressClick = true;
    onLongPress();
  });
  anchor.addEventListener(
    "click",
    (event) => {
      if (!suppressClick) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      suppressClick = false;
    },
    true,
  );
  anchor.addEventListener("pointerdown", (event) => {
    suppressClick = false;
    if (event.pointerType !== "touch") return;
    cancel();
    origin = { x: event.clientX, y: event.clientY };
    anchor.dataset.pressing = "true";
    timer = setTimeout(() => {
      cancel();
      if (!anchor.isConnected) return;
      suppressClick = true;
      onLongPress();
    }, LONG_PRESS_MILLISECONDS);
  });
  anchor.addEventListener("pointermove", (event) => {
    if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > MOVE_TOLERANCE_PX) cancel();
  });
  for (const event of ["pointerup", "pointercancel", "pointerleave"]) anchor.addEventListener(event, cancel);
}
