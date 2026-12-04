import { hasOpenSheet } from "./BottomSheet";
import type { IconName } from "./Icon";
import { createSidebarRow } from "./SidebarRow";
import { createThreadIcon } from "./ThreadIcon";
import "./Sidebar.css";

/**
 * 指の向きを判断する距離。WebViewは数px動いた時点でスクロールを始めるかを決め、以後の指の動きを止められなくなるため、それより前に判断する。
 * はっきり横でなければ、もう少し動くまで待つ。
 */
const SWIPE_DECIDE = 4;
const SWIPE_SLOP = 10;
/** 離したときにこの速さ（px/ms）を超えていれば、引いた距離によらず向きのとおりに開閉する。 */
const FLING_VELOCITY = 0.15;
/** 開閉のアニメーションがtransitionendを出さなかったときに、閉じ終えたとみなすまでの時間。 */
const CLOSE_FALLBACK_MILLISECONDS = 400;
const DOCK_MEDIA = "(min-width: 86rem)";

export type Sidebar = {
  element: HTMLDialogElement;
  dock: HTMLElement;
  open: () => void;
  close: () => void;
  isOpen: () => boolean;
  /**
   * 画面のどこからでも、右へ払って開き、開いたサイドバーの上で左へ払って閉じる。引いている間は指に追従する。
   * 横に送れる表やコード、入力欄、スライダー、文字を選んでいる間は、その操作を優先して開かない。
   */
  bindSwipe: (surface: HTMLElement, canOpen: () => boolean) => void;
  /** いま見ている画面の行を目立たせる。どの行の画面でもない（スレッドを開いている）ときはnull。 */
  setCurrent: (place: SidebarPlace | null) => void;
  setThreads: (threads: readonly SidebarThread[]) => void;
  setCurrentThread: (id: string | null) => void;
};

export type SidebarThread = { id: string; title: string; icon: string };

export type SidebarPlace = "list" | "theme" | "settings";

/** 指の下に、横へ送れる要素や、横の動きを自分で使う要素があるか。 */
function ownsHorizontalTouch(target: Element, surface: HTMLElement): boolean {
  if (
    target.closest(
      "input, textarea, select, [contenteditable], [role=slider]",
    )
  )
    return true;
  for (
    let node: Element | null = target;
    node && node !== surface;
    node = node.parentElement
  ) {
    const overflow = getComputedStyle(node).overflowX;
    if (
      (overflow === "auto" || overflow === "scroll") &&
      node.scrollWidth > node.clientWidth + 1
    )
      return true;
  }
  return false;
}

export function createSidebar(callbacks: {
  onList: () => void;
  onSettings: () => void;
  onTheme: () => void;
  onThread: (id: string) => void;
  onVisibilityChange: () => void;
}): Sidebar {
  const dialog = document.createElement("dialog");
  dialog.className = "sidebar-dialog";
  dialog.setAttribute("aria-label", "サイドバー");
  // 開いたときに最初の行へ焦点が移り、枠が出るのを避ける。
  dialog.tabIndex = -1;
  dialog.autofocus = true;
  // 暗くする幕は::backdropでなく要素で持ち、引いている量に合わせて濃さを変える。
  const scrim = document.createElement("div");
  scrim.className = "sidebar-scrim";
  const drawer = document.createElement("div");
  drawer.className = "sidebar-drawer";
  const header = document.createElement("header");
  header.className = "sidebar-header";
  const title = document.createElement("span");
  title.className = "sidebar-title";
  title.textContent = "Itoguchi";
  header.append(title);
  const places = document.createElement("nav");
  places.className = "sidebar-places";
  places.setAttribute("aria-label", "画面");
  const rows = new Map<SidebarPlace, HTMLElement>();
  const place = (key: SidebarPlace, icon: IconName, label: string, onSelect: () => void) => {
    const row = createSidebarRow(icon, label, {
      navigation: true,
      onSelect: () => {
        close();
        onSelect();
      },
    });
    rows.set(key, row);
    return row;
  };
  places.append(place("list", "list", "一覧", callbacks.onList), place("theme", "palette", "テーマ", callbacks.onTheme), place("settings", "settings", "設定", callbacks.onSettings));
  const recent = document.createElement("nav");
  recent.className = "sidebar-threads";
  recent.setAttribute("aria-labelledby", "sidebar-threads-heading");
  recent.hidden = true;
  const recentHeading = document.createElement("h2");
  recentHeading.className = "sidebar-section-heading";
  recentHeading.id = "sidebar-threads-heading";
  recentHeading.textContent = "最近のスレッド";
  const recentRows = document.createElement("div");
  recent.append(recentHeading, recentRows);
  let currentThread: string | null = null;
  const threadButtons = new Map<string, HTMLButtonElement>();
  function markCurrentThread(): void {
    for (const [id, button] of threadButtons) {
      if (id === currentThread) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    }
  }
  const scroll = document.createElement("div");
  scroll.className = "sidebar-scroll";
  scroll.append(places, recent);
  drawer.append(header, scroll);
  dialog.append(scrim, drawer);
  const dock = document.createElement("aside");
  dock.className = "sidebar-dock";
  dock.setAttribute("aria-label", "サイドバー");
  const wide = matchMedia(DOCK_MEDIA);
  const docked = () => wide.matches;
  function dockIfWide(): void {
    if (docked()) {
      finishClose();
      dock.append(drawer);
    } else {
      dialog.append(drawer);
    }
    dock.hidden = !docked();
  }

  /** 開いている割合。0で閉じ、1で開く。 */
  function setProgress(progress: number, dragging: boolean): void {
    dialog.dataset.dragging = String(dragging);
    dialog.style.setProperty("--sidebar-progress", String(progress));
  }

  let closing: ReturnType<typeof setTimeout> | undefined;
  function finishClose(): void {
    clearTimeout(closing);
    closing = undefined;
    if (dialog.open) dialog.close();
  }

  function open(): void {
    if (docked()) return;
    clearTimeout(closing);
    closing = undefined;
    if (!dialog.open) {
      setProgress(0, true);
      dialog.showModal();
      callbacks.onVisibilityChange();
      // 閉じた位置を一度描いてから動かし、開くアニメーションを見せる。
      drawer.getBoundingClientRect();
    }
    setProgress(1, false);
  }

  function close(): void {
    if (!dialog.open || closing !== undefined) return;
    setProgress(0, false);
    closing = setTimeout(finishClose, CLOSE_FALLBACK_MILLISECONDS);
  }

  drawer.addEventListener("transitionend", (event) => {
    if (event.target === drawer && closing !== undefined) finishClose();
  });
  scrim.addEventListener("click", close);
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener("close", callbacks.onVisibilityChange);
  dockIfWide();
  wide.addEventListener("change", dockIfWide);

  function bindSwipe(surface: HTMLElement, canOpen: () => boolean): void {
    let swipe: {
      x: number;
      y: number;
      from: 0 | 1;
      progress: number;
      active: boolean;
      samples: { time: number; x: number }[];
    } | null = null;

    function onStart(event: TouchEvent): void {
      swipe = null;
      const touch = event.touches[0];
      const target = event.target;
      if (!touch || event.touches.length !== 1) return;
      if (!(target instanceof Element) || hasOpenSheet() || docked()) return;
      let from: 0 | 1;
      if (dialog.open) {
        if (closing !== undefined || !dialog.contains(target)) return;
        from = 1;
      } else {
        const selection = document.getSelection();
        if (!canOpen() || (selection && !selection.isCollapsed)) return;
        if (ownsHorizontalTouch(target, surface)) return;
        from = 0;
      }
      swipe = {
        x: touch.clientX,
        y: touch.clientY,
        from,
        progress: from,
        active: false,
        samples: [{ time: event.timeStamp, x: touch.clientX }],
      };
    }

    function onMove(event: TouchEvent): void {
      const touch = event.touches[0];
      if (!touch || !swipe) return;
      const dx = touch.clientX - swipe.x;
      const dy = touch.clientY - swipe.y;
      if (!swipe.active) {
        const distance = Math.hypot(dx, dy);
        if (distance < SWIPE_DECIDE) return;
        const toward = swipe.from === 0 ? dx > 0 : dx < 0;
        const clear = Math.abs(dx) > Math.abs(dy) * 1.5;
        if (!clear && distance < SWIPE_SLOP && Math.abs(dx) > Math.abs(dy))
          return;
        // 縦の送りや逆向きの動き、すでに送りが始まった指は、サイドバーへ渡さない。
        if (Math.abs(dx) <= Math.abs(dy) || !toward || !event.cancelable) {
          swipe = null;
          return;
        }
        swipe.active = true;
        if (!dialog.open) {
          setProgress(0, true);
          dialog.showModal();
          callbacks.onVisibilityChange();
        }
      }
      event.preventDefault();
      swipe.progress = Math.min(
        1,
        Math.max(0, swipe.from + dx / drawer.offsetWidth),
      );
      setProgress(swipe.progress, true);
      swipe.samples.push({ time: event.timeStamp, x: touch.clientX });
      if (swipe.samples.length > 6) swipe.samples.shift();
    }

    function onEnd(event: TouchEvent): void {
      const ended = swipe;
      swipe = null;
      if (!ended?.active) return;
      // 引いた後の指の離しを、下にある行やボタンの押下にしない。
      event.preventDefault();
      const first = ended.samples[0];
      const latest = ended.samples.at(-1);
      const elapsed = first && latest ? latest.time - first.time : 0;
      // 止めてから離した指は、払ったことにしない。
      const resting = latest ? event.timeStamp - latest.time > 100 : true;
      const velocity =
        first && latest && elapsed > 0 && !resting
          ? (latest.x - first.x) / elapsed
          : 0;
      const opens =
        Math.abs(velocity) > FLING_VELOCITY
          ? velocity > 0
          : ended.progress > 0.5;
      if (opens) setProgress(1, false);
      else close();
    }

    function onCancel(): void {
      const ended = swipe;
      swipe = null;
      if (!ended?.active) return;
      if (ended.from === 1) setProgress(1, false);
      else close();
    }

    // 最前面に出したサイドバーへは、本体に付けた処理が指を止められる形で届かないため、サイドバーにも付ける。
    // 同じ指を二度扱わないよう、サイドバーの中の指はサイドバー側だけが扱う。
    const owners: [HTMLElement, boolean][] = [
      [surface, false],
      [dialog, true],
    ];
    for (const [node, inside] of owners) {
      const own = (event: TouchEvent) =>
        event.target instanceof Node &&
        dialog.contains(event.target) === inside;
      node.addEventListener(
        "touchstart",
        (event) => {
          if (own(event)) onStart(event);
        },
        { passive: true },
      );
      node.addEventListener(
        "touchmove",
        (event) => {
          if (own(event)) onMove(event);
        },
        { passive: false },
      );
      node.addEventListener("touchend", (event) => {
        if (own(event)) onEnd(event);
      });
      node.addEventListener("touchcancel", (event) => {
        if (own(event)) onCancel();
      });
    }
  }

  return {
    element: dialog,
    dock,
    open,
    close,
    isOpen: () => dialog.open,
    bindSwipe,
    setCurrent(current) {
      for (const [key, row] of rows) {
        const button = row.querySelector("button")!;
        if (key === current) button.setAttribute("aria-current", "page");
        else button.removeAttribute("aria-current");
      }
    },
    setThreads(threads) {
      threadButtons.clear();
      recentRows.replaceChildren(
        ...threads.map((thread) => {
          const row = createSidebarRow(createThreadIcon(thread.id, thread.icon), thread.title, {
            onSelect: () => {
              close();
              callbacks.onThread(thread.id);
            },
          });
          threadButtons.set(thread.id, row.querySelector("button")!);
          return row;
        }),
      );
      recent.hidden = threads.length === 0;
      markCurrentThread();
    },
    setCurrentThread(id) {
      currentThread = id;
      markCurrentThread();
    },
  };
}
