import "./PopupMenu.css";

let nextPopupId = 0;
/** 長押しと判断するまでの時間。Androidの既定の長押しに合わせる。 */
const LONG_PRESS_MILLISECONDS = 400;
/** 長押しでメニューを開いたときに要素から上げる出来事。触覚の応答はホストの画面が返す。 */
export const LONG_PRESS_EVENT = "meply-long-press";

const openMenus = new Set<HTMLElement>();
const menuListeners = new Set<() => void>();

/** 開いているメニューが変わるたびに呼ぶ。戻る操作でメニューを閉じるため、ホストの画面が開閉を追う。 */
export function onMenusChange(listener: () => void): void {
  menuListeners.add(listener);
}

/** 要素ごと取り除かれたメニューは閉じる出来事を出さないため、数える前に除く。 */
function pruneMenus(): void {
  for (const menu of openMenus) {
    if (!menu.isConnected || !menu.matches(":popover-open"))
      openMenus.delete(menu);
  }
}

export function hasOpenMenu(): boolean {
  pruneMenus();
  return openMenus.size > 0;
}

/** 開いているメニューを閉じる。閉じたものが無ければfalse。 */
export function closeOpenMenus(): boolean {
  pruneMenus();
  if (openMenus.size === 0) return false;
  for (const menu of [...openMenus]) menu.hidePopover();
  return true;
}

export type PopupPlacement =
  | "below-center"
  | "below-end"
  | "above-end"
  | "pointer"
  | "over-start";
type AnchoredPlacement = Exclude<PopupPlacement, "pointer">;

/** 要素に沿って開くメニューの左上の位置。画面に収める補正は呼び出し側で行う。over-startは、要素を覆うように左下の角を要素の左下に合わせて上へ広げ、gapは要素の外側へはみ出す幅になる。below-centerは、要素ではなく画面の左右の中央に置く。 */
function anchoredPosition(
  placement: AnchoredPlacement,
  rect: DOMRect,
  box: { width: number; height: number },
  gap: number,
  fitsAbove: boolean,
  viewport: { left: number; width: number },
): { x: number; y: number } {
  const below = rect.bottom + gap;
  switch (placement) {
    case "above-end":
      return {
        x: rect.right - box.width,
        y: fitsAbove ? rect.top - box.height - gap : below,
      };
    case "over-start":
      return { x: rect.left - gap, y: below - box.height };
    case "below-center":
      return {
        x: viewport.left + (viewport.width - box.width) / 2,
        y: below,
      };
    case "below-end":
      return { x: rect.right - box.width, y: below };
  }
}

export function createPopupMenu(
  anchor: HTMLElement,
  options: {
    label: string;
    role?: "menu" | "dialog";
    /** `pointer`は長押しした指の位置へ開く。指を置けない開き方では要素の位置を使う。 */
    placement: PopupPlacement;
    context?: boolean;
    gap?: number;
  },
): { element: HTMLElement; open: () => void; close: () => void } {
  const menu = document.createElement("div");
  menu.className = "popup-menu";
  menu.id = `popup-menu-${++nextPopupId}`;
  menu.popover = "auto";
  menu.setAttribute("role", options.role ?? "menu");
  menu.setAttribute("aria-label", options.label);
  menu.dataset.placement = options.placement;
  anchor.setAttribute("aria-haspopup", options.role ?? "menu");
  anchor.setAttribute("aria-controls", menu.id);
  anchor.setAttribute("aria-expanded", "false");

  /** 長押しした指の位置。ChatGPTと同じく、メニューの左上を指に合わせ、画面からはみ出す分だけずらす。 */
  let pressPoint: { x: number; y: number } | null = null;

  function position(): void {
    const rect = anchor.getBoundingClientRect();
    // 現れるときの縮小を含めない本来の大きさで、画面に収まる位置を決める。
    const box = { width: menu.offsetWidth, height: menu.offsetHeight };
    const viewport = window.visualViewport;
    const left = viewport?.offsetLeft ?? 0;
    const top = viewport?.offsetTop ?? 0;
    const width = viewport?.width ?? document.documentElement.clientWidth;
    const height = viewport?.height ?? document.documentElement.clientHeight;
    const gap = options.gap ?? 12;
    const point = options.placement === "pointer" ? pressPoint : null;
    // 指の位置が無い（キーボードなど）ときの長押しは、要素の下へ右端を揃えて開く。
    const { x, y } =
      point ??
      anchoredPosition(
        options.placement === "pointer" ? "below-end" : options.placement,
        rect,
        box,
        gap,
        rect.top - box.height - gap >= top + 12,
        { left, width },
      );
    const menuLeft = Math.max(
      left + 12,
      Math.min(x, left + width - box.width - 12),
    );
    const menuTop = Math.max(
      top + 12,
      Math.min(y, top + height - box.height - 12),
    );
    menu.style.left = `${menuLeft}px`;
    menu.style.top = `${menuTop}px`;
    if (point) {
      menu.style.transformOrigin = `${point.x - menuLeft}px ${point.y - menuTop}px`;
    }
  }

  function open(): void {
    if (!menu.matches(":popover-open")) menu.showPopover();
    position();
  }

  /** 長押しで開く。すでに開いていれば、触覚の応答を重ねない。 */
  function openByPress(point: { x: number; y: number } | null): void {
    if (menu.matches(":popover-open")) return;
    pressPoint = point;
    open();
    anchor.dispatchEvent(new CustomEvent(LONG_PRESS_EVENT, { bubbles: true }));
  }

  function close(): void {
    menu.hidePopover();
  }

  if (options.context) {
    anchor.tabIndex = 0;
    let suppressClick = false;
    anchor.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      suppressClick = true;
      openByPress({ x: event.clientX, y: event.clientY });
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
    let timer: ReturnType<typeof setTimeout> | undefined;
    let origin = { x: 0, y: 0 };
    // 押している間だけ要素を押下の見た目にする。長押しでメニューが開いたら戻す。
    const cancel = () => {
      clearTimeout(timer);
      delete anchor.dataset.pressing;
    };
    anchor.addEventListener("pointerdown", (event) => {
      suppressClick = false;
      if (event.pointerType !== "touch") return;
      cancel();
      origin = { x: event.clientX, y: event.clientY };
      anchor.dataset.pressing = "true";
      timer = setTimeout(() => {
        cancel();
        if (anchor.isConnected) {
          suppressClick = true;
          openByPress(origin);
        }
      }, LONG_PRESS_MILLISECONDS);
    });
    anchor.addEventListener("pointermove", (event) => {
      if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 10)
        cancel();
    });
    for (const event of ["pointerup", "pointercancel", "pointerleave"])
      anchor.addEventListener(event, cancel);
  } else {
    anchor.addEventListener("pointerdown", (event) => event.preventDefault());
    anchor.addEventListener("click", () =>
      menu.matches(":popover-open") ? close() : open(),
    );
  }

  anchor.addEventListener("keydown", (event) => {
    if (
      event.key === "ArrowDown" ||
      event.key === "ContextMenu" ||
      (event.shiftKey && event.key === "F10")
    ) {
      event.preventDefault();
      open();
      menu.querySelector<HTMLButtonElement>("button")?.focus();
    }
  });
  menu.addEventListener("keydown", (event) => {
    const items = Array.from(
      menu.querySelectorAll<HTMLButtonElement>("button"),
    );
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      items[
        (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) %
          items.length
      ]?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      close();
      anchor.focus();
    } else if (event.key === "Tab") close();
  });
  let listeners: AbortController | undefined;
  const resize = new ResizeObserver(position);
  menu.addEventListener("toggle", () => {
    const visible = menu.matches(":popover-open");
    if (visible) openMenus.add(menu);
    else openMenus.delete(menu);
    for (const listener of menuListeners) listener();
    anchor.setAttribute("aria-expanded", String(visible));
    listeners?.abort();
    resize.disconnect();
    if (visible) {
      resize.observe(menu);
      listeners = new AbortController();
      const listenerOptions = { signal: listeners.signal };
      window.addEventListener("resize", position, listenerOptions);
      window.visualViewport?.addEventListener(
        "resize",
        position,
        listenerOptions,
      );
      window.visualViewport?.addEventListener(
        "scroll",
        position,
        listenerOptions,
      );
      document.addEventListener("scroll", position, {
        ...listenerOptions,
        capture: true,
      });
    }
  });
  return { element: menu, open, close };
}
