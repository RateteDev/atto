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
type Direction = (width: number, height: number) => Sheet[];

const CYAN: Rgb = [95, 233, 245];
const VIOLET: Rgb = [143, 123, 255];
const PINK: Rgb = [255, 122, 217];
const YELLOW: Rgb = [255, 224, 102];
const STAR: Rgb = [226, 222, 255];
const FAR_TOWER: Rgb = [92, 78, 200];
const MIDDLE_TOWER: Rgb = [40, 32, 112];
const NEAR_TOWER: Rgb = [9, 7, 30];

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
  { span: 1, step: 48, tint: 0.05, rim: 0.16, loose: 0.1 },
  { span: 0.7, step: 24, tint: 0.065, rim: 0.24, loose: 0.26 },
  { span: 0.44, step: 12, tint: 0.085, rim: 0.5, loose: 0.42 },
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

const mosaic: Direction = (width, height) => [
  strataSheet("right top", Math.round(Math.min(width * 1.05, 720)), Math.round(Math.min(height * 0.8, 700)), 1),
  strataSheet("left bottom", Math.round(Math.min(width * 0.9, 560)), Math.round(Math.min(height * 0.5, 460)), 0.8),
];

function skySheet(width: number, height: number): Sheet {
  return {
    position: "left top",
    width,
    height,
    paint(still, live, random) {
      const count = Math.round((width * height) / 2300);
      for (let i = 0; i < count; i++) {
        const x = Math.floor(random() * width);
        const y = Math.floor(random() ** 1.9 * height);
        const size = random() < 0.12 ? 2 : 1;
        const tint = random();
        still.fillStyle = ink(tint < 0.7 ? STAR : tint < 0.86 ? CYAN : PINK, (0.22 + random() * 0.5) * (1 - y / height) ** 1.2);
        still.fillRect(x, y, size, size);
      }
      const sparkles = Math.max(3, Math.round(width / 210));
      for (let i = 0; i < sparkles; i++) {
        const x = Math.floor(((i + 0.15 + random() * 0.7) / sparkles) * width);
        const y = Math.floor(14 + random() * height * 0.22);
        still.fillStyle = ink(i % 3 === 0 ? YELLOW : CYAN, 0.6 * (1 - y / height));
        still.fillRect(x - 3, y, 7, 1);
        still.fillRect(x, y - 3, 1, 7);
        still.fillStyle = ink(STAR, 0.8 * (1 - y / height));
        still.fillRect(x - 1, y - 1, 3, 3);
      }
    },
  };
}

function skylineSheet(width: number, height: number): Sheet {
  return {
    position: "left bottom",
    width,
    height,
    paint(still, live, random) {
      const rhythm = (x: number, phase: number) => 0.62 + 0.38 * Math.sin(x / 71 + phase) * Math.sin(x / 173 + phase * 2.3);
      const haze = (color: Rgb, top: number, upper: number, lower: number) => {
        const fill = still.createLinearGradient(0, top, 0, height);
        fill.addColorStop(0, ink(color, upper));
        fill.addColorStop(1, ink(color, lower));
        return fill;
      };
      function row(tallest: number, shortest: number, widest: number, phase: number, build: (left: number, top: number, wide: number) => void): void {
        let x = -Math.floor(random() * 12);
        while (x < width) {
          const wide = Math.round(12 + random() * (widest - 12));
          const tall = Math.round(height * (shortest + random() * (tallest - shortest)) * rhythm(x, phase));
          build(x, height - tall, wide);
          x += wide + (random() < 0.3 ? Math.round(random() * 5) : 0);
        }
      }
      const radius = Math.round(Math.max(60, Math.min(120, width * 0.06 + 40)));
      const moonX = Math.round(width * 0.27);
      const moonY = Math.round(height - radius * 1.25);
      for (let line = -radius; line < radius; line++) {
        const below = line / radius - 0.05;
        if (below > 0 && (below * 8) % 1 < 0.2 + Math.floor(below * 8) * 0.1) continue;
        const half = Math.round(Math.sqrt(radius * radius - line * line));
        const depth = (line + radius) / (radius * 2);
        still.fillStyle = ink(blend(VIOLET, PINK, depth), 0.26 - depth * 0.1);
        still.fillRect(moonX - half, moonY + line, half * 2, 1);
      }
      const spire = Math.round(width * 0.66);
      still.fillStyle = haze(FAR_TOWER, 0, 0.3, 0.05);
      still.fillRect(spire, 26, 6, height);
      still.fillRect(spire - 5, 58, 16, height);
      still.fillRect(spire + 2, 6, 2, 20);
      live.fillStyle = ink(PINK, 0.95);
      live.fillRect(spire + 1, 3, 4, 4);
      row(0.82, 0.34, 34, 0.4, (left, top, wide) => {
        still.fillStyle = haze(FAR_TOWER, top, 0.26, 0.05);
        still.fillRect(left, top, wide, height - top);
        if (random() < 0.45) still.fillRect(left + Math.round(wide * 0.2), top - Math.round(4 + random() * 10), Math.round(wide * 0.5), 14);
        if (random() < 0.18) still.fillRect(left + Math.round(wide / 2), top - Math.round(12 + random() * 16), 1, 30);
      });
      row(0.58, 0.22, 44, 2.1, (left, top, wide) => {
        still.fillStyle = haze(MIDDLE_TOWER, top, 0.82, 0.5);
        still.fillRect(left, top, wide, height - top);
        still.fillStyle = ink(VIOLET, 0.22);
        still.fillRect(left, top, wide, 1);
        for (let y = top + 5; y < height - 4; y += 6) {
          for (let x = left + 3; x < left + wide - 3; x += 5) {
            if (random() > 0.07) continue;
            still.fillStyle = ink(random() < 0.6 ? CYAN : PINK, 0.3);
            still.fillRect(x, y, 2, 2);
          }
        }
      });
      row(0.36, 0.1, 58, 4.4, (left, top, wide) => {
        still.fillStyle = ink(NEAR_TOWER, 0.96);
        still.fillRect(left, top, wide, height - top);
        if (random() < 0.4) still.fillRect(left + Math.round(wide * 0.25), top - 7, Math.round(wide * 0.45), 7);
        if (random() < 0.22) {
          const mast = left + Math.round(wide * 0.7);
          still.fillRect(mast, top - 16, 1, 16);
          live.fillStyle = ink(PINK, 0.9);
          live.fillRect(mast - 1, top - 18, 3, 3);
        }
        still.fillStyle = ink(CYAN, 0.3);
        still.fillRect(left, top, wide, 1);
        for (let y = top + 6; y < height - 5; y += 7) {
          for (let x = left + 4; x < left + wide - 5; x += 6) {
            if (random() > 0.17) continue;
            const tint = random();
            still.fillStyle = ink(tint < 0.5 ? CYAN : tint < 0.78 ? YELLOW : PINK, 0.42 + random() * 0.4);
            still.fillRect(x, y, 2, 3);
          }
        }
      });
    },
  };
}

const city: Direction = (width, height) => [
  skySheet(width, Math.round(Math.min(height * 0.62, 640))),
  skylineSheet(width, Math.round(Math.max(170, Math.min(height * 0.27, 300)))),
];

const DIRECTIONS: Record<string, Direction> = { mosaic, city };

function paintBackdrop(): void {
  const root = document.documentElement;
  const direction = DIRECTIONS[root.dataset.gameBg ?? ""] ?? mosaic;
  const random = createRandom(BACKDROP_SEED);
  const still: string[] = [];
  const live: string[] = [];
  for (const sheet of direction(window.innerWidth, window.innerHeight)) {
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
  const observer = new MutationObserver(paintBackdrop);
  observer.observe(root, { attributes: true, attributeFilter: ["data-game-bg"] });
  window.addEventListener("resize", repaintSoon);
  document.addEventListener("visibilitychange", rest);
  paintBackdrop();
  rest();
  return () => {
    window.clearTimeout(waiting);
    observer.disconnect();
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
