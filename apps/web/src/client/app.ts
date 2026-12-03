const bridge = (window as unknown as { ItoguchiApp?: { exit: () => void } }).ItoguchiApp;

export const canExitApp = bridge !== undefined;

export function exitApp(): void {
  if (!bridge) throw new Error("exitApp is called outside the Android app");
  bridge.exit();
}
