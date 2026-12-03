/**
 * 発言の通知の登録。Androidのアプリが渡す窓口（MainActivity の ItoguchiPush）があるときだけ、端末を通知の宛先として場へ登録させる。
 * 登録はアプリがWebViewと同じログイン状態で送るので、ログインを確かめたあとに呼ぶ。ブラウザと、窓口を持たない古いアプリでは何もしない。
 */
const bridge = (window as unknown as { ItoguchiPush?: { register: () => void } }).ItoguchiPush;

export function registerForPush(): void {
  bridge?.register();
}
