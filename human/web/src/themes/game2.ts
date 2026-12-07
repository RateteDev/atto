const PIECES = 9;
const LIFE_MILLISECONDS = 520;
const REBUILD_WAIT_MILLISECONDS = 160;
const BACKDROP_SEED = 20240607;
const BLEED = 44;
const MOVING_NEAR_CORNER = 1;
const MOVING_FALLOFF = 0.9;
type Rgb = readonly [number, number, number];
type Random = () => number;
type Corner = "right top" | "left bottom";
type Point = readonly [number, number];
type Piece = { left: number; top: number; size: number; color: string; alpha: number; plate: number; awayX: number; awayY: number; phase: number | null };
type Stack = { corner: Corner; width: number; height: number; images: string[]; pieces: Piece[] };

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

function buildStack(corner: Corner, width: number, height: number, strength: number, random: Random, pick: Random): Stack | null {
  const right = corner === "right top";
  const place = (x: number, y: number, wide: number, tall: number): Point => (right ? [width - x - wide, BLEED + y] : [BLEED + x, height - y - tall]);
  const reach = (along: number) => (1 - Math.min(1, along) ** 0.6) ** (1 / 0.6);
  const images: string[] = [];
  const pieces: Piece[] = [];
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
      const lively = MOVING_NEAR_CORNER - along * MOVING_FALLOFF;
      if (index > 0 && depth > 0 && random() < 0.8) {
        const tooth = 12;
        const [left, top] = place(x + Math.floor(random() * (step / tooth)) * tooth, depth, tooth, tooth);
        const out = 20 + Math.round(random() * 4) * 4;
        const piece = {
          left,
          top,
          size: tooth,
          color: ink(hue, 1),
          alpha: (index === 2 ? 0.62 : 0.4) * strength,
          plate: index,
          awayX: (right ? -1 : 1) * (Math.round(random() * 2) - 1) * 8,
          awayY: right ? out : -out,
          phase: (along * 1.6 + random() * 0.15) % 1,
        };
        if (pick() < lively) pieces.push(piece);
      }
      const size = step / (random() < 0.5 ? 2 : 4);
      for (let y = depth + size; y < depth + step * 3; y += size) {
        const away = (y - depth) / (step * 3);
        if (random() > plate.loose * (1 - away) ** 1.6) continue;
        const [left, top] = place(x + Math.floor(random() * (step / size)) * size, y, size, size);
        const bright = random() < 0.4;
        const moving = bright && pick() < lively;
        const along4 = (Math.round(random() * 4) - 2) * 4;
        const out = 12 + Math.round(random() * 4) * 4;
        const shade = bright ? (moving ? 0.75 : 0.3) * strength : (0.14 + random() * 0.3) * (1 - away) * strength;
        const phase = bright ? (along * 1.6 + 0.2 + random() * 0.2) % 1 : null;
        pieces.push({
          left,
          top,
          size,
          color: ink(hue, 1),
          alpha: shade,
          plate: index,
          awayX: right ? -along4 : along4,
          awayY: right ? out : -out,
          phase: moving ? phase : null,
        });
      }
      for (let y = 0; y < depth - step; y += step) {
        if (random() > 0.22) continue;
        context.fillStyle = ink(hue, plate.tint * (0.5 + random()) * strength);
        rect(x, y, step, step);
      }
    }
    images.push(canvas.toDataURL());
  }
  return { corner, width, height, images, pieces };
}

function mountBackdrop(host: HTMLElement, moving: boolean): () => void {
  const random = createRandom(BACKDROP_SEED);
  const pick = createRandom(BACKDROP_SEED + 1);
  const width = window.innerWidth;
  const height = window.innerHeight;
  const stacks = [
    buildStack("right top", Math.round(Math.min(width * 0.86, 680)), Math.round(Math.min(height * 0.58, 640)), 1, random, pick),
    buildStack("left bottom", Math.round(Math.min(width * 0.8, 520)), Math.round(Math.min(height * 0.36, 400)), 0.8, random, pick),
  ];
  const backdrop = document.createElement("div");
  backdrop.className = "game2-backdrop";
  backdrop.dataset.themeBackdrop = "";
  backdrop.setAttribute("aria-hidden", "true");
  for (const stack of stacks) {
    if (!stack) continue;
    const layer = document.createElement("div");
    layer.className = "game2-backdrop-corner";
    layer.dataset.corner = stack.corner;
    layer.style.width = `${stack.width + BLEED}px`;
    layer.style.height = `${stack.height + BLEED}px`;
    const plates = stack.images.map((image) => {
      const element = document.createElement("div");
      element.className = "game2-backdrop-plate";
      element.style.backgroundImage = `url("${image}")`;
      return element;
    });
    for (const piece of stack.pieces) {
      const element = document.createElement("span");
      element.className = "game2-backdrop-piece";
      element.style.left = `${piece.left}px`;
      element.style.top = `${piece.top}px`;
      element.style.width = `${piece.size}px`;
      element.style.height = `${piece.size}px`;
      element.style.setProperty("--piece-color", piece.color);
      element.style.setProperty("--piece-alpha", piece.alpha.toFixed(3));
      if (moving && piece.phase !== null) {
        element.dataset.moving = "true";
        element.style.setProperty("--piece-away-x", `${piece.awayX}px`);
        element.style.setProperty("--piece-away-y", `${piece.awayY}px`);
        element.style.setProperty("--piece-phase", piece.phase.toFixed(3));
      }
      plates[piece.plate]?.append(element);
    }
    layer.append(...plates);
    backdrop.append(layer);
  }
  host.prepend(backdrop);
  return () => backdrop.remove();
}

function startBackdrop(): () => void {
  const root = document.documentElement;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let unmount: (() => void) | null = null;
  let waiting: number | undefined;
  const build = () => {
    const host = document.querySelector<HTMLElement>(".chat-screen");
    if (!host) return;
    seeker.disconnect();
    unmount?.();
    unmount = mountBackdrop(host, !reduced.matches);
  };
  let builtWidth = window.innerWidth;
  const buildSoon = () => {
    if (window.innerWidth === builtWidth) return;
    builtWidth = window.innerWidth;
    window.clearTimeout(waiting);
    waiting = window.setTimeout(build, REBUILD_WAIT_MILLISECONDS);
  };
  const rest = () => root.toggleAttribute("data-game2-resting", document.hidden);
  const seeker = new MutationObserver(build);
  seeker.observe(document.body, { childList: true, subtree: true });
  window.addEventListener("resize", buildSoon);
  reduced.addEventListener("change", build);
  document.addEventListener("visibilitychange", rest);
  build();
  rest();
  return () => {
    window.clearTimeout(waiting);
    seeker.disconnect();
    window.removeEventListener("resize", buildSoon);
    reduced.removeEventListener("change", build);
    document.removeEventListener("visibilitychange", rest);
    root.removeAttribute("data-game2-resting");
    unmount?.();
  };
}

export function startGame2Effects(): () => void {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const stopBackdrop = startBackdrop();
  function burst(event: PointerEvent): void {
    if (reduced.matches) return;
    const origin = document.createElement("div");
    origin.className = "game2-burst";
    origin.style.left = `${event.clientX}px`;
    origin.style.top = `${event.clientY}px`;
    for (let i = 0; i < PIECES; i++) {
      const piece = document.createElement("span");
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
    for (const left of document.querySelectorAll(".game2-burst")) left.remove();
  };
}
