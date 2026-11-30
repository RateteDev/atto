// ゲームのテーマの演出。押した場所から、ドットのかけらを散らす。見た目は game.css の .game-burst が持つ。

const PIECES = 9;
const LIFE_MILLISECONDS = 520;
const REPAINT_WAIT_MILLISECONDS = 160;
const BACKDROP_SEED = 20240607;

type Rgb = readonly [number, number, number];
type Random = () => number;
type Sheet = {
  position: string;
  width: number;
  height: number;
  paint: (still: CanvasRenderingContext2D, live: CanvasRenderingContext2D, random: Random) => void;
};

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

function strataSheet(corner: "right top" | "left bottom", width: number, height: number, strength: number): Sheet {
  return {
    position: corner,
    width,
    height,
    paint(still, live, random) {
      const rect = (target: CanvasRenderingContext2D, x: number, y: number, wide: number, tall: number) =>
        corner === "right top" ? target.fillRect(width - x - wide, y, wide, tall) : target.fillRect(x, height - y - tall, wide, tall);
      const reach = (along: number) => (1 - Math.min(1, along) ** 0.6) ** (1 / 0.6);
      for (const plate of PLATES) {
        const wide = width * plate.span;
        const tall = height * plate.span;
        const step = plate.step;
        let before = tall;
        for (let x = 0; x < wide; x += step) {
          const along = (x + step / 2) / wide;
          const wobble = random() < 0.3 ? (random() < 0.5 ? step : -step) : 0;
          const depth = Math.max(0, Math.round((tall * reach(along)) / step) * step + wobble);
          const hue = spectrum(Math.max(0, Math.min(1, 0.5 - along * 0.55 + (depth / tall) * 0.6)));
          still.fillStyle = ink(hue, plate.tint * strength);
          rect(still, x, 0, step, depth);
          still.fillStyle = ink(hue, plate.rim * strength);
          rect(still, x, depth - 1, step, 1);
          rect(still, x, Math.min(before, depth), 1, Math.abs(before - depth));
          before = depth;
          const piece = step / (random() < 0.5 ? 2 : 4);
          for (let y = depth + piece; y < depth + step * 3; y += piece) {
            const away = (y - depth) / (step * 3);
            if (random() > plate.loose * (1 - away) ** 1.6) continue;
            const offset = Math.floor(random() * (step / piece)) * piece;
            if (random() < 0.2) {
              live.fillStyle = ink(hue, 0.7 * strength);
              rect(live, x + offset, y, piece, piece);
            } else {
              still.fillStyle = ink(hue, (0.14 + random() * 0.3) * (1 - away) * strength);
              rect(still, x + offset, y, piece, piece);
            }
          }
          for (let y = 0; y < depth - step; y += step) {
            if (random() > 0.22) continue;
            still.fillStyle = ink(hue, plate.tint * (0.5 + random()) * strength);
            rect(still, x, y, step, step);
          }
        }
      }
    },
  };
}

const backdropSheets = (width: number, height: number): Sheet[] => [
  strataSheet("right top", Math.round(Math.min(width * 0.86, 680)), Math.round(Math.min(height * 0.58, 640)), 1),
  strataSheet("left bottom", Math.round(Math.min(width * 0.8, 520)), Math.round(Math.min(height * 0.36, 400)), 0.8),
];

function paintBackdrop(): void {
  const root = document.documentElement;
  const random = createRandom(BACKDROP_SEED);
  const still: string[] = [];
  const live: string[] = [];
  for (const sheet of backdropSheets(window.innerWidth, window.innerHeight)) {
    const stillCanvas = document.createElement("canvas");
    const liveCanvas = document.createElement("canvas");
    for (const canvas of [stillCanvas, liveCanvas]) {
      canvas.width = sheet.width;
      canvas.height = sheet.height;
    }
    const stillContext = stillCanvas.getContext("2d");
    const liveContext = liveCanvas.getContext("2d");
    if (!stillContext || !liveContext) return;
    sheet.paint(stillContext, liveContext, random);
    still.push(`url("${stillCanvas.toDataURL()}") ${sheet.position} no-repeat`);
    live.push(`url("${liveCanvas.toDataURL()}") ${sheet.position} no-repeat`);
  }
  root.style.setProperty("--game-backdrop", still.join(", "));
  root.style.setProperty("--game-backdrop-live", live.join(", "));
}

function startBackdrop(): () => void {
  const root = document.documentElement;
  let waiting: number | undefined;
  const repaintSoon = () => {
    window.clearTimeout(waiting);
    waiting = window.setTimeout(paintBackdrop, REPAINT_WAIT_MILLISECONDS);
  };
  const rest = () => root.toggleAttribute("data-game-resting", document.hidden);
  window.addEventListener("resize", repaintSoon);
  document.addEventListener("visibilitychange", rest);
  paintBackdrop();
  rest();
  return () => {
    window.clearTimeout(waiting);
    window.removeEventListener("resize", repaintSoon);
    document.removeEventListener("visibilitychange", rest);
    root.removeAttribute("data-game-resting");
    root.style.removeProperty("--game-backdrop");
    root.style.removeProperty("--game-backdrop-live");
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
