// ドットのテーマの演出。開いている間に届いたエージェントの投稿を、1文字ずつ打ち出す。

const TICK_MILLISECONDS = 28;
/** 長い投稿でも、打ち終わるまでの時間をこの長さまでに収める。 */
const LONGEST_MILLISECONDS = 2400;

type Typing = { finish: () => void };

/**
 * 本文の文字を頭から順に見せる。まだ打っていない文字は見えない要素へ移すだけで、場所は取らせたままにする。
 * 文字を消してから足すと、打つたびに投稿の高さが変わり、読んでいる位置が動く。
 */
function typewrite(body: HTMLElement): Typing {
  // 先に文字の節を集めてから書き換える。歩きながら要素を足すと、足した要素の中の文字まで拾い続ける。
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    if (text.data.trim() && !text.parentElement?.closest("svg, style, script, button")) texts.push(text);
  }
  const pending: { shown: Text; rest: HTMLElement }[] = [];
  let total = 0;
  for (const text of texts) {
    const rest = document.createElement("span");
    rest.className = "pixel-untyped";
    rest.textContent = text.data;
    total += text.data.length;
    text.data = "";
    text.after(rest);
    pending.push({ shown: text, rest });
  }
  const step = Math.max(1, Math.ceil(total / (LONGEST_MILLISECONDS / TICK_MILLISECONDS)));
  function advance(count: number): void {
    let left = count;
    while (left > 0 && pending.length > 0) {
      const { shown, rest } = pending[0]!;
      const hidden = rest.textContent ?? "";
      const moved = hidden.slice(0, left);
      shown.data += moved;
      left -= moved.length;
      if (moved.length === hidden.length) {
        rest.remove();
        pending.shift();
      } else rest.textContent = hidden.slice(moved.length);
    }
    if (pending.length === 0) window.clearInterval(timer);
  }
  const timer = window.setInterval(() => advance(step), TICK_MILLISECONDS);
  return { finish: () => advance(Number.POSITIVE_INFINITY) };
}

export function startPixelEffects(): () => void {
  const typing = new Set<Typing>();
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  // 届いた投稿には、並びに足すときに data-motion="rise" が付いている。開いたときにまとめて出す投稿には付かない。
  const observer = new MutationObserver((records) => {
    if (reduced.matches) return;
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (!(node instanceof HTMLElement) || !node.matches('.post[data-human="false"][data-motion="rise"]')) continue;
        const body = node.querySelector<HTMLElement>(".post-body");
        if (body) typing.add(typewrite(body));
      }
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
  return () => {
    observer.disconnect();
    for (const entry of typing) entry.finish();
    typing.clear();
  };
}
