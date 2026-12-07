import "./ShareBar.css";

export type ShareBar = {
  element: HTMLElement;
  setRange: (range: readonly [number, number] | null) => void;
  setBusy: (busy: boolean) => void;
};

export function createShareBar(callbacks: { onCancel: () => void; onSubmit: () => void }): ShareBar {
  const bar = document.createElement("div");
  bar.className = "share-bar";
  bar.hidden = true;
  const hint = document.createElement("p");
  hint.className = "share-bar-hint";
  hint.setAttribute("aria-live", "polite");
  const actions = document.createElement("div");
  actions.className = "share-bar-actions";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "share-bar-cancel pressable";
  cancel.textContent = "やめる";
  cancel.addEventListener("click", callbacks.onCancel);
  const submit = document.createElement("button");
  submit.type = "button";
  submit.className = "share-bar-submit pressable";
  submit.addEventListener("click", callbacks.onSubmit);
  actions.append(cancel, submit);
  bar.append(hint, actions);

  let range: readonly [number, number] | null = null;
  let busy = false;
  function render(): void {
    hint.textContent = range ? "別の投稿を押すと、終わりの投稿を選び直します" : "始めの投稿を押してください";
    submit.textContent = busy ? "作っています…" : range ? (range[0] === range[1] ? `#${range[0]} で作る` : `#${range[0]}〜#${range[1]} で作る`) : "共有HTMLを作る";
    submit.disabled = busy || !range;
  }
  render();
  return {
    element: bar,
    setRange(next) {
      range = next;
      render();
    },
    setBusy(next) {
      busy = next;
      render();
    },
  };
}
