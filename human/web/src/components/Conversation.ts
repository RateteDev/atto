import type { ZoomTarget } from "../article/figures";
import { createRelativeTime } from "../client/format";
import { play } from "../client/motion";
import { copyWithFeedback } from "../article/clipboard";
import { renderAgentBody, renderHumanBody } from "../client/posts";
import { createAvatar, displayName, isHuman, mentionedAgents } from "../client/profiles";
import { pathOf } from "../client/router";
import type { Post } from "../client/types";
import { createPostReaders, createReadersSheet, placeReaders, type Reader } from "./PostReaders";
import { createIcon } from "./Icon";
import { createIconButton } from "./IconButton";
import "./Conversation.css";
import "./UserMessage.css";

const RUN_GAP_MILLISECONDS = 10 * 60_000;

type Shown = { post: () => Post; sync: () => void; update?: (post: Post) => void };

export type Conversation = {
  element: HTMLElement;
  /** 別のスレッドを開く前に、投稿を空にする。 */
  clear: () => void;
  /** まだ出していない投稿を末尾へ足す。bottomなら最下部へ、arrivalなら足した最初の投稿の頭を上端へ送る。 */
  append: (posts: readonly Post[], place: "bottom" | "arrival" | "keep") => void;
  prepend: (posts: readonly Post[]) => void;
  first: () => number;
  /** 書き込んだ参加者のID。最近書いた順。 */
  authors: () => string[];
  /** 出している最後の投稿の番号。 */
  last: () => number;
  /** 最下部を見ているか。 */
  nearBottom: () => boolean;
  /** 指定の投稿を中央へ、無ければ最下部へ送る。 */
  reveal: (seq?: number) => void;
  /** スレッドの投稿を読んだ記録を差し替え、投稿の下の顔を描き直す。 */
  setReads: (reads: readonly (Reader & { seq: number })[]) => void;
  /** 誰かが読んだ投稿か。 */
  isRead: (seq: number) => boolean;
  /** 直した投稿を、保存した内容で描き直す。 */
  update: (post: Post) => void;
  /** 入力欄で直している投稿に印を付ける。直し終えたらnullを渡す。 */
  setEditing: (seq: number | null) => void;
  /** 参加者の名前・顔・呼びかけが変わったときに、出している投稿をすべて描き直す。 */
  redraw: () => void;
  /** 投稿を押して範囲を選ぶ状態にする。最初に押した投稿が始め、あとで押した投稿が終わりになる。 */
  startSelecting: (onChange: (range: readonly [number, number] | null) => void) => void;
  stopSelecting: () => void;
  /** 選んだ範囲の投稿の要素。並びの順に返す。 */
  selectedPosts: () => HTMLElement[];
};

/** 所有者が自分の投稿を直す操作。渡さなければ、どの投稿にも編集のボタンを出さない。直すのは下の入力欄で行う。 */
export type PostEditing = {
  /** 直せる書き手の投稿か。まだ誰も読んでいないことは、投稿の並びが確かめる。 */
  canEdit: (post: Post) => boolean;
  /** 編集のボタンが押された。 */
  start: (post: Post) => void;
};

/**
 * スレッドの投稿の並び。所有者の投稿は右の吹き出しに、エージェントの投稿は名前を添えて幅いっぱいに置く。
 * 所有者の投稿は吹き出しに合わせて右へ寄せる。
 * 投稿の下には操作を置く。エージェントの投稿は本文をコピーできる。所有者の投稿は誰も読んでいない間だけ直せ、読まれたあとは読んだ相手の顔を出す。
 * leadは投稿の並びの前に置く要素で、スレッドのタグのように投稿と一緒にスクロールさせたいものを渡す。
 */
const linkOf = (post: Post) => location.origin + location.pathname + pathOf({ view: "thread", id: post.thread_id, seq: post.seq });

export function createConversation(zoom: (target: ZoomTarget) => void, lead: HTMLElement, editing?: PostEditing): Conversation {
  const scroller = document.createElement("div");
  scroller.className = "conversation";
  const list = document.createElement("div");
  list.className = "posts";
  const readersSheet = createReadersSheet();
  scroller.append(lead, list, readersSheet.element);
  let first = 0;
  let last = 0;
  let authors: string[] = [];
  /** 投稿ごとの、読んだ相手（読んだ順）と、出している所有者の投稿。 */
  let reads = new Map<number, Reader[]>();
  const shown = new Map<number, Shown>();
  let continued = new Set<number>();
  let visibleReads = new Map<number, Reader[]>();
  let editingSeq: number | null = null;
  let selecting: ((range: readonly [number, number] | null) => void) | null = null;
  let picked: { start: number; end: number } | null = null;
  const selectedRange = (): readonly [number, number] | null => (picked ? [Math.min(picked.start, picked.end), Math.max(picked.start, picked.end)] : null);
  function markSelection(): void {
    const range = selectedRange();
    for (const post of list.querySelectorAll<HTMLElement>(":scope > .post")) {
      const seq = Number(post.id.slice(1));
      post.dataset.selected = String(range !== null && seq >= range[0] && seq <= range[1]);
      if (selecting) post.tabIndex = 0;
      else post.removeAttribute("tabindex");
    }
    list.dataset.selecting = String(selecting !== null);
  }
  function pick(post: HTMLElement): void {
    const seq = Number(post.id.slice(1));
    picked = picked ? { start: picked.start, end: seq } : { start: seq, end: seq };
    markSelection();
    selecting?.(selectedRange());
  }
  list.addEventListener(
    "click",
    (e) => {
      if (!selecting) return;
      const post = (e.target as Element).closest<HTMLElement>(".posts > .post");
      if (!post) return;
      e.preventDefault();
      e.stopPropagation();
      pick(post);
    },
    true,
  );
  list.addEventListener(
    "keydown",
    (e) => {
      if (!selecting || (e.key !== "Enter" && e.key !== " ")) return;
      const post = e.target instanceof HTMLElement && e.target.matches(".posts > .post") ? e.target : null;
      if (!post) return;
      e.preventDefault();
      pick(post);
    },
    true,
  );

  function layout(): void {
    const seqs = [...shown.keys()].sort((a, b) => a - b);
    const runs: number[][] = [];
    continued = new Set();
    let previous: Post | null = null;
    for (const seq of seqs) {
      const current = shown.get(seq)!.post();
      if (previous && isHuman(current.author) && previous.author === current.author && current.created_at - previous.created_at <= RUN_GAP_MILLISECONDS) {
        continued.add(seq);
        runs.at(-1)!.push(seq);
      } else runs.push([seq]);
      previous = current;
    }
    visibleReads = placeReaders(runs, reads);
    for (const post of shown.values()) post.sync();
  }

  const nearBottom = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120;
  // 画像が後から読み込まれて高さが変わっても、最下部を見ていたなら最下部に留める。
  let stick = true;
  let anchor: HTMLElement | null = null;
  const alignTop = (post: HTMLElement) => post.scrollIntoView({ block: "start" });
  scroller.addEventListener("scroll", () => (stick = nearBottom()), { passive: true });
  for (const input of ["pointerdown", "wheel", "keydown"] as const) {
    scroller.addEventListener(input, () => (anchor = null), { passive: true });
  }
  scroller.addEventListener(
    "load",
    () => {
      if (anchor) alignTop(anchor);
      else if (stick) scroller.scrollTop = scroller.scrollHeight;
    },
    true,
  );
  new ResizeObserver(() => {
    if (anchor) alignTop(anchor);
  }).observe(list);

  function renderPost(initial: Post): HTMLElement {
    let p = initial;
    const human = isHuman(p.author);
    const post = document.createElement("article");
    post.className = "post";
    post.dataset.human = String(human);
    post.id = `p${p.seq}`;
    const head = document.createElement("div");
    head.className = "post-head";
    const name = document.createElement("span");
    name.className = "post-author";
    name.textContent = displayName(p.author);
    const number = document.createElement("span");
    number.className = "post-seq";
    number.textContent = `#${p.seq}`;
    head.append(createAvatar(p.author), name, createRelativeTime(p.created_at), number);
    let body = human ? renderHumanBody(p, zoom) : renderAgentBody(p, zoom);

    const foot = document.createElement("div");
    foot.className = "post-foot";
    post.append(head, body, foot);
    if (!human) {
      const copy = createIconButton("copy", "本文をコピー", "post-action");
      copy.addEventListener("click", () => void copyWithFeedback(p.body, copy));
      const share = createIconButton("link", "この投稿へのリンクをコピー", "post-action");
      share.addEventListener("click", () => void copyWithFeedback(linkOf(p), share));
      foot.append(copy, share);
      shown.set(p.seq, { post: () => p, sync: () => {} });
      return post;
    }

    // 読んだ相手の顔は所有者の投稿にだけ出す。所有者が知りたいのは、自分の投稿が相手に届いたかどうかである。
    const readers = createPostReaders(() => readersSheet.open(reads.get(p.seq) ?? [], mentionedAgents(p.body)));
    const edit = createIconButton("edit", "編集", "post-action");
    edit.addEventListener("click", () => editing?.start(p));
    foot.append(edit, readers.element);
    /** 読んだ相手に合わせて、顔と編集のボタンを出し直す。誰かが読んだ投稿は直せない。 */
    function sync(): void {
      const inRun = continued.has(p.seq);
      head.hidden = inRun;
      post.dataset.continued = String(inRun);
      const faces = visibleReads.get(p.seq) ?? [];
      readers.set(faces);
      edit.hidden = !editing?.canEdit(p) || (reads.get(p.seq)?.length ?? 0) > 0;
      edit.setAttribute("aria-pressed", String(editingSeq === p.seq));
      post.dataset.editing = String(editingSeq === p.seq);
      foot.hidden = edit.hidden && faces.length === 0;
    }
    sync();
    shown.set(p.seq, {
      post: () => p,
      sync,
      update(next) {
        p = next;
        const fresh = renderHumanBody(p, zoom);
        body.replaceWith(fresh);
        body = fresh;
      },
    });
    return post;
  }

  return {
    element: scroller,
    clear() {
      list.replaceChildren();
      reads = new Map();
      shown.clear();
      continued = new Set();
      visibleReads = new Map();
      editingSeq = null;
      first = 0;
      last = 0;
      authors = [];
      stick = true;
      anchor = null;
    },
    append(posts, place) {
      // 開いたときの投稿は並び全体をまとめて出し、開いている間に届いた投稿は1つずつ下から出して、増えたことが分かるようにする。
      const arriving = last > 0;
      if (!arriving && posts.length > 0) play(list, "rise");
      let added: HTMLElement | null = null;
      for (const p of posts) {
        if (p.seq <= last) continue;
        const post = renderPost(p);
        if (arriving) post.dataset.motion = "rise";
        list.append(post);
        added ??= post;
        if (first === 0) first = p.seq;
        last = p.seq;
        authors = [p.author, ...authors.filter((a) => a !== p.author)];
      }
      layout();
      if (selecting) markSelection();
      if (place === "bottom") {
        anchor = null;
        scroller.scrollTop = scroller.scrollHeight;
      } else if (place === "arrival" && added) {
        anchor = added;
        alignTop(added);
      }
    },
    prepend(posts) {
      const older = posts.filter((p) => p.seq < first);
      if (older.length === 0) return;
      const height = scroller.scrollHeight;
      const top = scroller.scrollTop;
      list.prepend(...older.map(renderPost));
      layout();
      if (selecting) markSelection();
      first = older[0]!.seq;
      for (const p of [...older].reverse()) if (!authors.includes(p.author)) authors.push(p.author);
      scroller.scrollTop = top + scroller.scrollHeight - height;
    },
    authors: () => authors,
    first: () => first,
    last: () => last,
    nearBottom,
    setReads(list) {
      reads = new Map();
      for (const r of list) reads.set(r.seq, [...(reads.get(r.seq) ?? []), r]);
      layout();
    },
    isRead: (seq) => (reads.get(seq)?.length ?? 0) > 0,
    update: (post) => shown.get(post.seq)?.update?.(post),
    setEditing(seq) {
      editingSeq = seq;
      for (const post of shown.values()) post.sync();
    },
    redraw() {
      const top = scroller.scrollTop;
      const atBottom = nearBottom();
      for (const [seq, entry] of [...shown]) list.querySelector(`#p${seq}`)?.replaceWith(renderPost(entry.post()));
      layout();
      scroller.scrollTop = atBottom ? scroller.scrollHeight : top;
    },
    startSelecting(onChange) {
      selecting = onChange;
      picked = null;
      markSelection();
      onChange(null);
    },
    stopSelecting() {
      selecting = null;
      picked = null;
      markSelection();
    },
    selectedPosts() {
      const range = selectedRange();
      if (!range) return [];
      return [...list.querySelectorAll<HTMLElement>(":scope > .post")].filter((post) => {
        const seq = Number(post.id.slice(1));
        return seq >= range[0] && seq <= range[1];
      });
    },
    reveal(seq) {
      const target = seq ? list.querySelector<HTMLElement>(`#p${seq}`) : null;
      stick = !target;
      anchor = target;
      if (target) {
        alignTop(target);
        // 飛んできた先の投稿を一度照らし、どれが当たった投稿かを示す。
        play(target, "flash");
      }
      else scroller.scrollTop = scroller.scrollHeight;
    },
  };
}
