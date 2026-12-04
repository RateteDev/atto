import { inAndroidApp } from "./app";

const CHIME = [
  { at: 0, frequency: 880 },
  { at: 0.12, frequency: 1320 },
];
const CHIME_VOLUME = 0.15;
const CHIME_LENGTH = 0.4;

const toastable = !inAndroidApp && "Notification" in window;
let audio: AudioContext | undefined;

export function prepareDesktopAlerts(): void {
  if (inAndroidApp) return;
  const ready = () => {
    removeEventListener("pointerdown", ready);
    removeEventListener("keydown", ready);
    audio = new AudioContext();
    if (toastable && Notification.permission === "default") void Notification.requestPermission();
  };
  addEventListener("pointerdown", ready);
  addEventListener("keydown", ready);
}

export function isAway(): boolean {
  return document.visibilityState === "hidden" || !document.hasFocus();
}

export function chime(): void {
  if (!audio) return;
  void audio.resume();
  const now = audio.currentTime;
  for (const tone of CHIME) {
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    const start = now + tone.at;
    oscillator.frequency.value = tone.frequency;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(CHIME_VOLUME, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, start + CHIME_LENGTH);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(start);
    oscillator.stop(start + CHIME_LENGTH);
  }
}

export function toast(message: { title: string; body: string; tag: string }, onOpen: () => void): void {
  if (!toastable || Notification.permission !== "granted") return;
  const notification = new Notification(message.title, { body: message.body, tag: message.tag, icon: "/icon.svg" });
  notification.addEventListener("click", () => {
    window.focus();
    notification.close();
    onOpen();
  });
}
