import type { ZoomTarget } from "../article/figures";
import { createRelativeTime } from "../client/format";
import { play } from "../client/motion";
import { renderAgentBody, renderHumanBody } from "../client/posts";
import { createAvatar, displayName, isHuman, isSystem, mentionedAgents } from "../client/profiles";
import type { Post } from "../client/types";
import { createPostReaders, createReadersSheet, type PostReaders, type Reader } from "./PostReaders";
import { createIcon } from "./Icon";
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
  /** スレッドの投稿を読んだ記録を差し替え、時刻の右の顔を描き直す。 */
  setReads: (reads: readonly (Reader & { seq: number })[]) => void;
};

/**
 * スレッドの投稿の並び。所有者の投稿はMeplyの発言と同じ右の吹き出しに、エージェントの投稿は名前を添えて幅いっぱいに置く。
 * Meplyと違って書き手が複数いるので、エージェントの投稿には書き手と時刻を、所有者の投稿には時刻だけを添える。
 * leadは投稿の並びの前に置く要素で、スレッドのタグのように投稿と一緒にスクロールさせたいものを渡す。
 */
export function createConversation(zoom: (target: ZoomTarget) => void, lead: HTMLElement): Conversation {
  const scroller = document.createElement("div");
  scroller.className = "conversation";
  const list = document.createElement("div");
  list.className = "posts";
  const readersSheet = createReadersSheet();
  scroller.append(lead, list, readersSheet.element);
  let last = 0;
  let authors: string[] = [];
  /** 投稿ごとの、読んだ相手（読んだ順）と、時刻の右の顔。 */
  let reads = new Map<number, Reader[]>();
  const shown = new Map<number, PostReaders>();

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

  function renderPost(p: Post): HTMLElement {
    if (isSystem(p.author)) return renderNotice(p);
    const human = isHuman(p.author);
    const post = document.createElement("article");
    post.className = "post";
    post.dataset.human = String(human);
    post.id = `p${p.seq}`;
    const head = document.createElement("div");
    head.className = "post-head";
    const time = createRelativeTime(p.created_at);
    const readers = createPostReaders(() => readersSheet.open(reads.get(p.seq) ?? [], mentionedAgents(p.body)));
    readers.set(reads.get(p.seq) ?? []);
    shown.set(p.seq, readers);
    if (human) head.append(time, readers.element);
    else {
      const name = document.createElement("span");
      name.className = "post-author";
      name.textContent = displayName(p.author);
      head.append(createAvatar(p.author), name, time, readers.element);
    }
    post.append(head, human ? renderHumanBody(p, zoom) : renderAgentBody(p, zoom));
    return post;
  }

  return {
    element: scroller,
    clear() {
      list.replaceChildren();
      reads = new Map();
      shown.clear();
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
      for (const [seq, readers] of shown) readers.set(reads.get(seq) ?? []);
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
