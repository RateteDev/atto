import { STATE_LABEL } from "../client/overview";
import type { ThreadState } from "../client/types";
import { createMenuItem } from "./MenuItem";
import { createIconButton } from "./IconButton";
import { createBottomSheet, hasOpenSheet } from "./BottomSheet";
import { bindLongPress } from "./LongPress";
import { createSidebarProfile } from "./SidebarProfile";
import { createSidebarRow } from "./SidebarRow";
import { createSidebarSection } from "./SidebarSection";
import "./Sidebar.css";

export type SidebarThread = { id: string; title: string; state: ThreadState };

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

export type Sidebar = {
  element: HTMLDialogElement;
  open: () => void;
  close: () => void;
  isOpen: () => boolean;
  /**
   * 画面のどこからでも、右へ払って開き、開いたサイドバーの上で左へ払って閉じる。引いている間は指に追従する。
   * 横に送れる表やコード、入力欄、スライダー、文字を選んでいる間は、その操作を優先して開かない。
   */
  bindSwipe: (surface: HTMLElement, canOpen: () => boolean) => void;
  /** スレッドの一覧。開いているものだけを並べ、閉じたものは一覧の画面で見る。 */
  setThreads: (threads: readonly SidebarThread[]) => void;
  /** 承認を待っているログインの要求の数。 */
  setPending: (count: number) => void;
};

type SectionKey = "open";

const FOLD_KEY = "itoguchi.sidebar.collapsed";

/** 畳んだ節を端末に残す。localStorageが使えない文脈では、開いている間だけ覚える。 */
function foldStore(): {
  get: () => Set<string>;
  set: (keys: Set<string>) => void;
} {
  let memory = new Set<string>();
  try {
    const storage = window.localStorage;
    return {
      get: () => {
        try {
          const saved: unknown = JSON.parse(storage.getItem(FOLD_KEY) ?? "[]");
          return new Set(
            Array.isArray(saved)
              ? saved.filter((key) => typeof key === "string")
              : [],
          );
        } catch {
          return new Set();
        }
      },
      set: (keys) => storage.setItem(FOLD_KEY, JSON.stringify([...keys])),
    };
  } catch {
    return {
      get: () => new Set(memory),
      set: (keys) => {
        memory = new Set(keys);
      },
    };
  }
}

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

/**
 * 上にダッシュボードと一覧への行、その下に開いているスレッドを並べる。行を長押しすると、そのスレッドの操作を開く。
 * 閉じたスレッドまで並べると一覧の画面と同じものが2か所にできるので、ここには置かない。
 */
export function createSidebar(callbacks: {
  onDashboard: () => void;
  onList: () => void;
  onOpenThread: (id: string) => void;
  onNewThread: () => void;
  onSearch: () => void;
  /** 設定を開けない（アプリでない）ときはnull。 */
  onSettings: (() => void) | null;
  onVisibilityChange: () => void;
  onSetState: (id: string, state: ThreadState) => void;
  /** リンクのコピーを選んだ。itemは選んだ項目で、結果をそこへ示す。 */
  onCopyLink: (id: string, item: HTMLElement) => Promise<void>;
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
  const search = createIconButton(
    "search",
    "検索を開く",
    "sidebar-header-button",
  );
  search.addEventListener("click", () => {
    close();
    callbacks.onSearch();
  });
  header.append(title, search);
  const scroll = document.createElement("div");
  scroll.className = "sidebar-scroll";
  const places = document.createElement("nav");
  places.className = "sidebar-places";
  places.setAttribute("aria-label", "画面");
  const place = (icon: "home" | "list", label: string, onSelect: () => void) =>
    createSidebarRow(icon, label, {
      navigation: true,
      onSelect: () => {
        close();
        onSelect();
      },
    });
  places.append(place("home", "ホーム", callbacks.onDashboard), place("list", "スレッド一覧", callbacks.onList));
  const threads = document.createElement("nav");
  threads.setAttribute("aria-label", "開いているスレッド");
  scroll.append(places, threads);
  const { onSettings } = callbacks;
  const profile = createSidebarProfile(
    () => {
      close();
      callbacks.onNewThread();
    },
    onSettings
      ? () => {
          close();
          onSettings();
        }
      : null,
  );
  drawer.append(header, scroll, profile.element);
  const sheet = createBottomSheet("スレッドの操作");
  dialog.append(scrim, drawer, sheet.element);

  const folds = foldStore();

  function section(
    key: SectionKey,
    title: string,
    rows: readonly SidebarThread[],
  ): HTMLElement[] {
    if (rows.length === 0) return [];
    return [
      createSidebarSection(
        title,
        rows.map((row) => ({
          title: row.title,
          running: false,
          onContext: contextMenu(row),
          onSelect: () => {
            close();
            callbacks.onOpenThread(row.id);
          },
        })),
        {
          collapsed: folds.get().has(key),
          onToggle: (collapsed) => {
            const keys = folds.get();
            if (collapsed) keys.add(key);
            else keys.delete(key);
            folds.set(keys);
          },
        },
      ),
    ];
  }

  /**
   * 行を長押しすると、そのスレッドの操作を下から上がるシートで開く。
   * 投稿を直す・消す操作は持たないので、MeplyのメニューのうちItoguchiにある操作だけを置く。
   */
  function contextMenu(thread: SidebarThread): (anchor: HTMLElement) => void {
    return (anchor) =>
      bindLongPress(anchor, () => {
        const copy = createMenuItem({
          icon: "copy",
          label: "リンクをコピー",
          onSelect: () => void callbacks.onCopyLink(thread.id, copy).then(sheet.close),
        });
        const stateAction = createMenuItem({
          icon: "archive",
          label: thread.state === "closed" ? "開き直す" : "閉じる",
          onSelect: () => {
            sheet.close();
            callbacks.onSetState(thread.id, thread.state === "closed" ? "open" : "closed");
          },
        });
        sheet.open(thread.title, [copy, stateAction]);
      });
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
      if (!(target instanceof Element) || hasOpenSheet()) return;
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

  let rendered = "";
  return {
    element: dialog,
    open,
    close,
    isOpen: () => dialog.open,
    bindSwipe,
    setThreads(all) {
      const signature = JSON.stringify(all);
      if (signature === rendered) return;
      rendered = signature;
      threads.replaceChildren(
        ...section(
          "open",
          STATE_LABEL.open,
          all.filter((thread) => thread.state === "open"),
        ),
      );
    },
    setPending: profile.setPending,
  };
}
