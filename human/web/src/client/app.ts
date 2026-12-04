const bridge = (window as unknown as { AttoApp?: { exit: () => void } }).AttoApp;

export const inAndroidApp = bridge !== undefined;

export function exitApp(): void {
  if (!bridge) throw new Error("exitApp is called outside the Android app");
  bridge.exit();
}
