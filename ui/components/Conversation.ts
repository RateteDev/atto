import type { ZoomTarget } from "../article/figures";
import { formatTime } from "../client/format";
import { renderAgentBody, renderHumanBody } from "../client/posts";
import { createAvatar, displayName, isHuman } from "../client/profiles";
import type { Post } from "../client/types";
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
  scroller.append(lead, list);
  let last = 0;
  let authors: string[] = [];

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

  function renderPost(p: Post): HTMLElement {
    const human = isHuman(p.author);
    const post = document.createElement("article");
    post.className = "post";
    post.dataset.human = String(human);
    post.id = `p${p.seq}`;
    const head = document.createElement("div");
    head.className = "post-head";
    const time = document.createElement("time");
    time.dateTime = new Date(p.created_at).toISOString();
    time.textContent = formatTime(p.created_at);
    if (human) head.append(time);
    else {
      const name = document.createElement("span");
      name.className = "post-author";
      name.textContent = displayName(p.author);
      head.append(createAvatar(p.author), name, time);
    }
    post.append(head, human ? renderHumanBody(p, zoom) : renderAgentBody(p, zoom));
    return post;
  }

  return {
    element: scroller,
    clear() {
      list.replaceChildren();
      last = 0;
      authors = [];
      stick = true;
    },
    append(posts, toBottom) {
      for (const p of posts) {
        if (p.seq <= last) continue;
        list.append(renderPost(p));
        last = p.seq;
        authors = [p.author, ...authors.filter((a) => a !== p.author)];
      }
      if (toBottom) scroller.scrollTop = scroller.scrollHeight;
    },
    authors: () => authors,
    last: () => last,
    nearBottom,
    reveal(seq) {
      const target = seq ? list.querySelector<HTMLElement>(`#p${seq}`) : null;
      stick = !target;
      if (target) target.scrollIntoView({ block: "center" });
      else scroller.scrollTop = scroller.scrollHeight;
    },
  };
}
