// ゲームのテーマの演出。押した場所から、ドットのかけらを散らす。見た目は game.css の .game-burst が持つ。

const PIECES = 9;
const LIFE_MILLISECONDS = 520;
const REBUILD_WAIT_MILLISECONDS = 160;
const BACKDROP_SEED = 20240607;
const BLEED = 44;
const SIGNAL_PIXELS_PER_SLOW = 17;
const SIGNAL_TRAIL = [1, 0.5, 0.25] as const;
const PARALLAX_GAIN = 0.5;
const PARALLAX_DECAY = 0.92;
const PARALLAX_LIMIT = 40;
const PARALLAX_DEPTHS = [0.3, 0.6, 1] as const;

type Rgb = readonly [number, number, number];
type Random = () => number;
type Corner = "right top" | "left bottom";
type Point = readonly [number, number];
type Piece = { left: number; top: number; size: number; color: string; alpha: number; plate: number; awayX: number; awayY: number; phase: number | null };
type Stack = { corner: Corner; width: number; height: number; images: string[]; pieces: Piece[]; rims: Point[][] };
type Backdrop = { dispose: () => void; rest: (hidden: boolean) => void };

const CYAN: Rgb = [95, 233, 245];
const VIOLET: Rgb = [143, 123, 255];
const PINK: Rgb = [255, 122, 217];

function createRandom(seed: number): Random {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function ink(color: Rgb, alpha: number): string {
  return `rgb(${color[0]} ${color[1]} ${color[2]} / ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

function blend(from: Rgb, to: Rgb, amount: number): Rgb {
  const channel = (index: 0 | 1 | 2) => Math.round(from[index] + (to[index] - from[index]) * amount);
  return [channel(0), channel(1), channel(2)];
}

function spectrum(position: number): Rgb {
  return position < 0.5 ? blend(CYAN, VIOLET, position * 2) : blend(VIOLET, PINK, position * 2 - 1);
}

const PLATES = [
  { span: 1, step: 48, tint: 0.04, rim: 0.06, loose: 0 },
  { span: 0.68, step: 24, tint: 0.06, rim: 0.16, loose: 0.2 },
  { span: 0.42, step: 12, tint: 0.085, rim: 0.5, loose: 0.42 },
] as const;

function buildStack(corner: Corner, width: number, height: number, strength: number, random: Random): Stack | null {
  const right = corner === "right top";
  const place = (x: number, y: number, wide: number, tall: number): Point => (right ? [width - x - wide, BLEED + y] : [BLEED + x, height - y - tall]);
  const reach = (along: number) => (1 - Math.min(1, along) ** 0.6) ** (1 / 0.6);
  const images: string[] = [];
  const pieces: Piece[] = [];
  const rims: Point[][] = [];
  for (const [index, plate] of PLATES.entries()) {
    const canvas = document.createElement("canvas");
    canvas.width = width + BLEED;
    canvas.height = height + BLEED;
    const context = canvas.getContext("2d");
    if (!context) return null;
    const rect = (x: number, y: number, wide: number, tall: number) => context.fillRect(...place(x, y, wide, tall), wide, tall);
    const wide = width * plate.span;
    const tall = height * plate.span;
    const step = plate.step;
    const rim: Point[] = [];
    let before = tall;
    for (let x = 0; x < wide; x += step) {
      const along = (x + step / 2) / wide;
      const wobble = random() < 0.3 ? (random() < 0.5 ? step : -step) : 0;
      const depth = Math.max(0, Math.round((tall * reach(along)) / step) * step + wobble);
      const hue = spectrum(Math.max(0, Math.min(1, 0.5 - along * 0.55 + (depth / tall) * 0.6)));
      context.fillStyle = ink(hue, plate.tint * strength);
      rect(x, -BLEED, step, depth + BLEED);
      if (x === 0) rect(-BLEED, -BLEED, BLEED, depth + BLEED);
      context.fillStyle = ink(hue, plate.rim * strength);
      rect(x, depth - 1, step, 1);
      if (x === 0) rect(-BLEED, depth - 1, BLEED, 1);
      else rect(x, Math.min(before, depth), 1, Math.abs(before - depth));
      before = depth;
      if (depth > 0) rim.push(right ? [width - x, BLEED + depth] : [BLEED + x, height - depth], right ? [width - x - step, BLEED + depth] : [BLEED + x + step, height - depth]);
      if (index > 0 && depth > 0 && random() < 0.8) {
        const tooth = 12;
        const [left, top] = place(x + Math.floor(random() * (step / tooth)) * tooth, depth, tooth, tooth);
        const out = 20 + Math.round(random() * 4) * 4;
        pieces.push({
          left,
          top,
          size: tooth,
          color: ink(hue, 1),
          alpha: (index === 2 ? 0.62 : 0.4) * strength,
          plate: index,
          awayX: (right ? -1 : 1) * (Math.round(random() * 2) - 1) * 8,
          awayY: right ? out : -out,
          phase: (along * 1.6 + random() * 0.15) % 1,
        });
      }
      const size = step / (random() < 0.5 ? 2 : 4);
      for (let y = depth + size; y < depth + step * 3; y += size) {
        const away = (y - depth) / (step * 3);
        if (random() > plate.loose * (1 - away) ** 1.6) continue;
        const [left, top] = place(x + Math.floor(random() * (step / size)) * size, y, size, size);
        const bright = random() < 0.4;
        const along4 = (Math.round(random() * 4) - 2) * 4;
        const out = 12 + Math.round(random() * 4) * 4;
        pieces.push({
          left,
          top,
          size,
          color: ink(hue, 1),
          alpha: bright ? 0.75 * strength : (0.14 + random() * 0.3) * (1 - away) * strength,
          plate: index,
          awayX: right ? -along4 : along4,
          awayY: right ? out : -out,
          phase: bright ? (along * 1.6 + 0.2 + random() * 0.2) % 1 : null,
        });
      }
      for (let y = 0; y < depth - step; y += step) {
        if (random() > 0.22) continue;
        context.fillStyle = ink(hue, plate.tint * (0.5 + random()) * strength);
        rect(x, y, step, step);
      }
    }
    images.push(canvas.toDataURL());
    rims.push(rim);
  }
  return { corner, width, height, images, pieces, rims };
}

function runSignals(layer: HTMLElement, rims: readonly Point[][]): Animation[] {
  const slow = Number.parseFloat(getComputedStyle(layer).getPropertyValue("--motion-slow"));
  const animations: Animation[] = [];
  for (const [tone, rim] of rims.entries()) {
    const first = rim[0];
    if (!first || rim.length < 4) continue;
    const lengths = rim.map((point, index) => (index === 0 ? 0 : Math.abs(point[0] - rim[index - 1]![0]) + Math.abs(point[1] - rim[index - 1]![1])));
    const total = lengths.reduce((sum, length) => sum + length, 0);
    let travelled = 0;
    const path = rim.map((point, index) => {
      travelled += lengths[index]!;
      return { transform: `translate(${point[0]}px, ${point[1]}px)`, offset: travelled / total };
    });
    const duration = (total / SIGNAL_PIXELS_PER_SLOW) * slow;
    for (const [order, strength] of SIGNAL_TRAIL.entries()) {
      const dot = document.createElement("span");
      dot.className = "game-backdrop-signal";
      dot.dataset.tone = String(tone);
      layer.append(dot);
      const timing = { duration, iterations: Number.POSITIVE_INFINITY, delay: order * slow * 0.45, fill: "backwards" } as const;
      animations.push(dot.animate(path, timing));
      animations.push(dot.animate([{ opacity: 0 }, { opacity: strength, offset: 0.04 }, { opacity: strength, offset: 0.94 }, { opacity: 0 }], timing));
    }
  }
  return animations;
}

function runParallax(plates: readonly { element: HTMLElement; depth: number; side: number }[]): () => void {
  const tops = new WeakMap<EventTarget, number>();
  let shift = 0;
  let frame = 0;
  const settle = () => {
    frame = 0;
    shift *= PARALLAX_DECAY;
    const still = Math.abs(shift) < 0.2;
    for (const plate of plates) plate.element.style.transform = still ? "" : `translate3d(${(shift * plate.depth * plate.side * 0.25).toFixed(2)}px, ${(-shift * plate.depth).toFixed(2)}px, 0)`;
    if (still) shift = 0;
    else frame = requestAnimationFrame(settle);
  };
  const follow = (event: Event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const top = target.scrollTop;
    const before = tops.get(target);
    tops.set(target, top);
    if (before === undefined) return;
    shift = Math.max(-PARALLAX_LIMIT, Math.min(PARALLAX_LIMIT, shift + (top - before) * PARALLAX_GAIN));
    if (!frame) frame = requestAnimationFrame(settle);
  };
  document.addEventListener("scroll", follow, { capture: true, passive: true });
  return () => {
    document.removeEventListener("scroll", follow, { capture: true });
    cancelAnimationFrame(frame);
  };
}

function mountBackdrop(host: HTMLElement, motion: string): Backdrop {
  const random = createRandom(BACKDROP_SEED);
  const width = window.innerWidth;
  const height = window.innerHeight;
  const stacks = [
    buildStack("right top", Math.round(Math.min(width * 0.86, 680)), Math.round(Math.min(height * 0.58, 640)), 1, random),
    buildStack("left bottom", Math.round(Math.min(width * 0.8, 520)), Math.round(Math.min(height * 0.36, 400)), 0.8, random),
  ];
  const backdrop = document.createElement("div");
  backdrop.className = "game-backdrop";
  backdrop.dataset.motion = motion;
  backdrop.setAttribute("aria-hidden", "true");
  const animations: Animation[] = [];
  const plates: { element: HTMLElement; depth: number; side: number }[] = [];
  const circuits: { layer: HTMLElement; rims: Point[][] }[] = [];
  for (const stack of stacks) {
    if (!stack) continue;
    const layer = document.createElement("div");
    layer.className = "game-backdrop-corner";
    layer.dataset.corner = stack.corner;
    layer.style.width = `${stack.width + BLEED}px`;
    layer.style.height = `${stack.height + BLEED}px`;
    const elements = stack.images.map((image, index) => {
      const element = document.createElement("div");
      element.className = "game-backdrop-plate";
      element.style.backgroundImage = `url("${image}")`;
      plates.push({ element, depth: PARALLAX_DEPTHS[index] ?? 1, side: stack.corner === "right top" ? 1 : -1 });
      return element;
    });
    for (const piece of stack.pieces) {
      const element = document.createElement("span");
      element.className = "game-backdrop-piece";
      element.style.left = `${piece.left}px`;
      element.style.top = `${piece.top}px`;
      element.style.width = `${piece.size}px`;
      element.style.height = `${piece.size}px`;
      element.style.setProperty("--piece-color", piece.color);
      element.style.setProperty("--piece-alpha", piece.alpha.toFixed(3));
      if (piece.phase !== null) {
        element.dataset.moving = "true";
        element.style.setProperty("--piece-away-x", `${piece.awayX}px`);
        element.style.setProperty("--piece-away-y", `${piece.awayY}px`);
        element.style.setProperty("--piece-phase", piece.phase.toFixed(3));
      }
      elements[piece.plate]?.append(element);
    }
    layer.append(...elements);
    backdrop.append(layer);
    circuits.push({ layer, rims: stack.rims.slice(1) });
  }
  host.prepend(backdrop);
  if (motion === "i") for (const circuit of circuits) animations.push(...runSignals(circuit.layer, circuit.rims));
  const stopParallax = motion === "u" ? runParallax(plates) : () => {};
  return {
    dispose() {
      stopParallax();
      for (const animation of animations) animation.cancel();
      backdrop.remove();
    },
    rest(hidden) {
      for (const animation of animations) hidden ? animation.pause() : animation.play();
    },
  };
}

function startBackdrop(): () => void {
  const root = document.documentElement;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let mounted: Backdrop | null = null;
  let waiting: number | undefined;
  const build = () => {
    const host = document.querySelector<HTMLElement>(".chat-screen");
    if (!host) return;
    seeker.disconnect();
    mounted?.dispose();
    mounted = mountBackdrop(host, reduced.matches ? "none" : (root.dataset.gameMotion ?? "a"));
    mounted.rest(document.hidden);
  };
  const buildSoon = () => {
    window.clearTimeout(waiting);
    waiting = window.setTimeout(build, REBUILD_WAIT_MILLISECONDS);
  };
  const rest = () => {
    root.toggleAttribute("data-game-resting", document.hidden);
    mounted?.rest(document.hidden);
  };
  const seeker = new MutationObserver(build);
  const chooser = new MutationObserver(build);
  seeker.observe(document.body, { childList: true, subtree: true });
  chooser.observe(root, { attributes: true, attributeFilter: ["data-game-motion"] });
  window.addEventListener("resize", buildSoon);
  reduced.addEventListener("change", build);
  document.addEventListener("visibilitychange", rest);
  build();
  rest();
  return () => {
    window.clearTimeout(waiting);
    seeker.disconnect();
    chooser.disconnect();
    window.removeEventListener("resize", buildSoon);
    reduced.removeEventListener("change", build);
    document.removeEventListener("visibilitychange", rest);
    root.removeAttribute("data-game-resting");
    mounted?.dispose();
  };
}

export function startGameEffects(): () => void {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const stopBackdrop = startBackdrop();
  function burst(event: PointerEvent): void {
    if (reduced.matches) return;
    const origin = document.createElement("div");
    origin.className = "game-burst";
    origin.style.left = `${event.clientX}px`;
    origin.style.top = `${event.clientY}px`;
    for (let i = 0; i < PIECES; i++) {
      const piece = document.createElement("span");
      // かけらは円の上に均等に置いてから、向きと距離を少しずつ散らす。
      const angle = (i / PIECES) * Math.PI * 2 + Math.random() * 0.6;
      const distance = 22 + Math.random() * 30;
      piece.style.setProperty("--burst-x", `${Math.round(Math.cos(angle) * distance)}px`);
      piece.style.setProperty("--burst-y", `${Math.round(Math.sin(angle) * distance)}px`);
      piece.style.setProperty("--burst-size", `${4 + Math.round(Math.random() * 4)}px`);
      origin.append(piece);
    }
    document.body.append(origin);
    window.setTimeout(() => origin.remove(), LIFE_MILLISECONDS);
  }
  document.addEventListener("pointerdown", burst, { capture: true, passive: true });
  return () => {
    stopBackdrop();
    document.removeEventListener("pointerdown", burst, { capture: true });
    for (const left of document.querySelectorAll(".game-burst")) left.remove();
  };
}
