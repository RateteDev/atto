// ドットのテーマの演出。開いている間に届いたエージェントの投稿を1文字ずつ打ち出し、押した場所から粒を跳ねさせる。

const TICK_MILLISECONDS = 28;
/** 長い投稿でも、打ち終わるまでの時間をこの長さまでに収める。 */
const LONGEST_MILLISECONDS = 2400;

const DUST_PIECES = 7;
const DUST_LIFE_MILLISECONDS = 560;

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

  /** 押した場所から、粒を跳ね上げて落とす。見た目は pixel.css の .pixel-dust が持つ。 */
  function dust(event: PointerEvent): void {
    if (reduced.matches) return;
    const origin = document.createElement("div");
    origin.className = "pixel-dust";
    origin.style.left = `${event.clientX}px`;
    origin.style.top = `${event.clientY}px`;
    for (let i = 0; i < DUST_PIECES; i++) {
      const piece = document.createElement("span");
      piece.style.setProperty("--dust-x", `${Math.round((Math.random() - 0.5) * 72)}px`);
      piece.style.setProperty("--dust-up", `${-Math.round(14 + Math.random() * 26)}px`);
      piece.style.setProperty("--dust-down", `${Math.round(24 + Math.random() * 30)}px`);
      piece.append(document.createElement("i"));
      origin.append(piece);
    }
    document.body.append(origin);
    window.setTimeout(() => origin.remove(), DUST_LIFE_MILLISECONDS);
  }
  document.addEventListener("pointerdown", dust, { capture: true, passive: true });
  return () => {
    document.removeEventListener("pointerdown", dust, { capture: true });
    for (const left of document.querySelectorAll(".pixel-dust")) left.remove();
    observer.disconnect();
    for (const entry of typing) entry.finish();
    typing.clear();
  };
}
