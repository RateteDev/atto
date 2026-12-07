import { inAndroidApp } from "./app";

export function followBrowserKeyboard(): void {
  const viewport = window.visualViewport;
  if (inAndroidApp || !viewport) return;
  const root = document.documentElement;
  const update = () => {
    const zoomed = Math.abs(viewport.scale - 1) > 0.01;
    const covered = zoomed ? 0 : Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop));
    root.style.setProperty("--inset-ime", `${covered}px`);
  };
  viewport.addEventListener("resize", update);
  viewport.addEventListener("scroll", update);
  update();
}
