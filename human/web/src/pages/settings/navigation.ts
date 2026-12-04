/**
 * 設定の中の画面の重なり。最初の画面（一覧）の上に、開いた順に下位ページを積む。
 * 戻る操作は、積まれた下位ページを新しい順に閉じ、一覧まで戻ったあとだけ設定そのものを閉じる。
 */
export type Navigation<T> = {
  current: () => T;
  push: (screen: T) => void;
  /** 1つ戻る。一覧にいて戻れないときはfalseを返す。 */
  back: () => boolean;
  /** 一覧まで戻る。 */
  toRoot: () => void;
};

export function createNavigation<T>(
  root: T,
  onChange: (current: T, direction: "forward" | "back") => void,
): Navigation<T> {
  const stack: T[] = [root];
  const current = (): T => stack[stack.length - 1] as T;
  return {
    current,
    push(screen) {
      stack.push(screen);
      onChange(screen, "forward");
    },
    back() {
      if (stack.length === 1) return false;
      stack.pop();
      onChange(current(), "back");
      return true;
    },
    toRoot() {
      if (stack.length === 1) return;
      stack.length = 1;
      onChange(root, "back");
    },
  };
}
