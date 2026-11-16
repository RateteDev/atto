import type { ZoomTarget } from "../article/figures";
import { createRelativeTime } from "../client/format";
import { play } from "../client/motion";
import { copyWithFeedback } from "../article/clipboard";
import { renderAgentBody, renderHumanBody } from "../client/posts";
import { createAvatar, displayName, isHuman, isSystem, mentionedAgents } from "../client/profiles";
import type { Post } from "../client/types";
import { createPostReaders, createReadersSheet, type Reader } from "./PostReaders";
import { createIcon } from "./Icon";
import { createIconButton } from "./IconButton";
import "./Conversation.css";
import "./UserMessage.css";

export type Conversation = {
  element: HTMLElement;
  /** 別のスレッドを開く前に、投稿を空にする。 */
  clear: () => void;
  /** まだ出していない投稿を末尾へ足す。stickなら最下部へ送る。 */
  append: (posts: readonly Post[], stick: boolean) => void;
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
};

/** 所有者が自分の投稿を直す操作。渡さなければ、どの投稿にも編集のボタンを出さない。直すのは下の入力欄で行う。 */
export type PostEditing = {
  /** 直せる書き手の投稿か。まだ誰も読んでいないことは、投稿の並びが確かめる。 */
  canEdit: (post: Post) => boolean;
  /** 編集のボタンが押された。 */
  start: (post: Post) => void;
};

/**
 * スレッドの投稿の並び。所有者の投稿はMeplyの発言と同じ右の吹き出しに、エージェントの投稿は名前を添えて幅いっぱいに置く。
 * Meplyと違って書き手が複数いるので、どの投稿にも書き手と時刻を添える。所有者の投稿は吹き出しに合わせて右へ寄せる。
 * 投稿の下には操作を置く。エージェントの投稿は本文をコピーできる。所有者の投稿は誰も読んでいない間だけ直せ、読まれたあとは読んだ相手の顔を出す。
 * leadは投稿の並びの前に置く要素で、スレッドのタグのように投稿と一緒にスクロールさせたいものを渡す。
 */
export function createConversation(zoom: (target: ZoomTarget) => void, lead: HTMLElement, editing?: PostEditing): Conversation {
  const scroller = document.createElement("div");
  scroller.className = "conversation";
  const list = document.createElement("div");
  list.className = "posts";
  const readersSheet = createReadersSheet();
  scroller.append(lead, list, readersSheet.element);
  let last = 0;
  let authors: string[] = [];
  /** 投稿ごとの、読んだ相手（読んだ順）と、出している所有者の投稿。 */
  let reads = new Map<number, Reader[]>();
  const shown = new Map<number, { sync: () => void; update: (post: Post) => void }>();
  let editingSeq: number | null = null;

  const nearBottom = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120;
  // 画像が後から読み込まれて高さが変わっても、最下部を見ていたなら最下部に留める。
  let stick = true;
  scroller.addEventListener("scroll", () => (stick = nearBottom()), { passive: true });
  scroller.addEventListener(
    "load",
    () => {
      if (stick) scroller.scrollTop = scroller.scrollHeight;
    },
    true,
  );

  /**
   * 外の連携からの知らせ。Meplyの区切り通知と同じく、アイコン・送り主・本文の1行で示し、参加者の発言と見分けられるよう中央に置く。
   * 時刻は前後の投稿から分かるので出さない。本文は受け取るときに幅を確かめてあり、それでも入らない狭い画面では末尾を省く。
   */
  function renderNotice(p: Post): HTMLElement {
    const post = document.createElement("article");
    post.className = "post post-notice";
    post.id = `p${p.seq}`;
    const icon = createIcon("plugin");
    icon.classList.add("post-notice-icon");
    const from = document.createElement("span");
    from.className = "post-notice-from";
    from.textContent = `${displayName(p.author)}：`;
    const text = document.createElement("span");
    text.className = "post-notice-text";
    text.textContent = p.body;
    post.append(icon, from, text);
    return post;
  }

  function renderPost(initial: Post): HTMLElement {
    if (isSystem(initial.author)) return renderNotice(initial);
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
    head.append(createAvatar(p.author), name, createRelativeTime(p.created_at));
    let body = human ? renderHumanBody(p, zoom) : renderAgentBody(p, zoom);

    const foot = document.createElement("div");
    foot.className = "post-foot";
    post.append(head, body, foot);
    if (!human) {
      const copy = createIconButton("copy", "本文をコピー", "post-action");
      copy.addEventListener("click", () => void copyWithFeedback(p.body, copy));
      foot.append(copy);
      return post;
    }

    // 読んだ相手の顔は所有者の投稿にだけ出す。所有者が知りたいのは、自分の投稿が相手に届いたかどうかである。
    const readers = createPostReaders(() => readersSheet.open(reads.get(p.seq) ?? [], mentionedAgents(p.body)));
    const edit = createIconButton("edit", "編集", "post-action");
    edit.addEventListener("click", () => editing?.start(p));
    foot.append(edit, readers.element);
    /** 読んだ相手に合わせて、顔と編集のボタンを出し直す。誰かが読んだ投稿は直せない。 */
    function sync(): void {
      const list = reads.get(p.seq) ?? [];
      readers.set(list);
      edit.hidden = !editing?.canEdit(p) || list.length > 0;
      edit.setAttribute("aria-pressed", String(editingSeq === p.seq));
      post.dataset.editing = String(editingSeq === p.seq);
      foot.hidden = edit.hidden && list.length === 0;
    }
    sync();
    shown.set(p.seq, {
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
      editingSeq = null;
      last = 0;
      authors = [];
      stick = true;
    },
    append(posts, toBottom) {
      // 開いたときの投稿は並び全体をまとめて出し、開いている間に届いた投稿は1つずつ下から出して、増えたことが分かるようにする。
      const arriving = last > 0;
      if (!arriving && posts.length > 0) play(list, "rise");
      for (const p of posts) {
        if (p.seq <= last) continue;
        const post = renderPost(p);
        if (arriving) post.dataset.motion = "rise";
        list.append(post);
        last = p.seq;
        if (!isSystem(p.author)) authors = [p.author, ...authors.filter((a) => a !== p.author)];
      }
      if (toBottom) scroller.scrollTop = scroller.scrollHeight;
    },
    authors: () => authors,
    last: () => last,
    nearBottom,
    setReads(list) {
      reads = new Map();
      for (const r of list) reads.set(r.seq, [...(reads.get(r.seq) ?? []), r]);
      for (const post of shown.values()) post.sync();
    },
    isRead: (seq) => (reads.get(seq)?.length ?? 0) > 0,
    update: (post) => shown.get(post.seq)?.update(post),
    setEditing(seq) {
      editingSeq = seq;
      for (const post of shown.values()) post.sync();
    },
    reveal(seq) {
      const target = seq ? list.querySelector<HTMLElement>(`#p${seq}`) : null;
      stick = !target;
      if (target) {
        target.scrollIntoView({ block: "center" });
        // 飛んできた先の投稿を一度照らし、どれが当たった投稿かを示す。
        play(target, "flash");
      }
      else scroller.scrollTop = scroller.scrollHeight;
    },
  };
}
