/**
 * 指への反応。Androidのアプリが渡す窓口（MainActivity の ItoguchiHaptics）があるときだけ端末を震わせ、ブラウザでは何もしない。
 * 震え方は端末の設定に従う。tickは選択の切り替え、confirmは送信やコピーの成功、rejectは失敗に使う。
 */
export type Haptic = "tick" | "confirm" | "reject";

const bridge = (window as unknown as { ItoguchiHaptics?: { perform: (kind: string) => void } }).ItoguchiHaptics;

export function haptic(kind: Haptic): void {
  bridge?.perform(kind);
}
