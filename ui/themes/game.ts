// ゲームのテーマの演出。押した場所から、ドットのかけらを散らす。見た目は game.css の .game-burst が持つ。

const PIECES = 9;
const LIFE_MILLISECONDS = 520;

export function startGameEffects(): () => void {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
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
    document.removeEventListener("pointerdown", burst, { capture: true });
    for (const left of document.querySelectorAll(".game-burst")) left.remove();
  };
}
