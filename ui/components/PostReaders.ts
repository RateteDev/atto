import { createRelativeTime } from "../client/format";
import { play } from "../client/motion";
import { createAvatar, displayName } from "../client/profiles";
import { createBottomSheet } from "./BottomSheet";
import "./PostReaders.css";

export type Reader = { participant: string; read_at: number };

/** 投稿の下に並べる顔の数。1つのスレッドで同時に呼ぶ相手はたいてい1〜2体で、増えたときだけ…で省く。 */
const MAX_FACES = 6;

export type PostReaders = {
  element: HTMLButtonElement;
  set: (readers: readonly Reader[]) => void;
};

/**
 * 投稿の下に、読んだ相手の小さな顔を読んだ順に重ねて並べる。読んだ相手がいなければ何も出さない。
 * 押すと onOpen を呼び、読んだ相手と時刻の一覧を開く。
 */
export function createPostReaders(onOpen: () => void): PostReaders {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "post-readers";
  button.hidden = true;
  button.addEventListener("click", onOpen);
  /** 前に描いたときの人数。最初に描くときは動かさず、開いている間に読んだ相手が増えたときだけ顔を弾ませる。 */
  let count: number | null = null;
  return {
    element: button,
    set(readers) {
      const grew = count !== null && readers.length > count;
      count = readers.length;
      button.hidden = readers.length === 0;
      button.setAttribute("aria-label", `読んだ相手：${readers.map((r) => displayName(r.participant)).join("、")}`);
      const faces = readers.slice(0, MAX_FACES).map((r) => createAvatar(r.participant));
      const more = document.createElement("span");
      more.className = "post-readers-more";
      more.textContent = "…";
      button.replaceChildren(...faces, ...(readers.length > MAX_FACES ? [more] : []));
      if (grew) play(button, "pop");
    },
  };
}

export function placeReaders(seqs: readonly number[], reads: ReadonlyMap<number, readonly Reader[]>): Map<number, Reader[]> {
  const last = new Map<string, number>();
  for (const seq of seqs) for (const reader of reads.get(seq) ?? []) last.set(reader.participant, Math.max(seq, last.get(reader.participant) ?? 0));
  const placed = new Map<number, Reader[]>();
  for (const seq of seqs) placed.set(seq, (reads.get(seq) ?? []).filter((reader) => last.get(reader.participant) === seq));
  return placed;
}

/** 読んだ相手の一覧を下から出す。呼びかけたのにまだ読んでいない相手も「まだ」として並べ、誰を待っているかが分かるようにする。 */
export function createReadersSheet(): { element: HTMLDialogElement; open: (readers: readonly Reader[], mentioned: readonly string[]) => void } {
  const sheet = createBottomSheet("この投稿を読んだ相手");
  function row(participant: string, readAt: number | null): HTMLElement {
    const item = document.createElement("div");
    item.className = "reader-row";
    item.dataset.read = String(readAt !== null);
    const name = document.createElement("span");
    name.className = "reader-row-name";
    name.textContent = displayName(participant);
    let when: HTMLElement;
    if (readAt === null) {
      when = document.createElement("span");
      when.textContent = "まだ";
    } else when = createRelativeTime(readAt);
    when.classList.add("reader-row-time");
    item.append(createAvatar(participant), name, when);
    return item;
  }
  return {
    element: sheet.element,
    open(readers, mentioned) {
      const read = new Set(readers.map((r) => r.participant));
      sheet.open([...readers.map((r) => row(r.participant, r.read_at)), ...mentioned.filter((id) => !read.has(id)).map((id) => row(id, null))]);
    },
  };
}
