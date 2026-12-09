import { firstCharacter } from "@atto/shared/thread-icon";
import { createThreadIcon } from "../components/ThreadIcon";
import type { ThreadRowData, ThreadRowMark } from "../components/ThreadRow";
import { plainText, titleOf } from "./posts";
import { createAvatar, displayName, isHuman } from "./profiles";
import type { Post, ThreadState, ThreadSummary } from "./types";

/** スレッドの状態の呼び名。GitHubのIssueと同じ英語の方が、状態として一目で読める。 */
export const STATE_LABEL: Record<ThreadState, string> = { open: "Open", archived: "Archived" };

/** 最後の投稿の抜粋。投稿が最初の1つだけなら、題として見せる最初の行と重ねず、その続きを見せる。 */
function excerptOf(thread: ThreadSummary): string {
  const body = thread.last_body ?? "";
  if (thread.post_count > 1) return plainText(body);
  const lines = body.split("\n");
  const first = lines.findIndex((l) => l.trim() && !/^:{2,3}/.test(l.trim()));
  return plainText(lines.slice(first + 1).join("\n"));
}

export const iconOf = (thread: ThreadSummary): string => thread.icon ?? firstCharacter(titleOf(thread));

export function rowDataOf(thread: ThreadSummary): ThreadRowData {
  return {
    title: titleOf(thread),
    icon: createThreadIcon(thread.id, iconOf(thread)),
    last:
      thread.last_author === null
        ? null
        : {
            avatar: createAvatar(thread.last_author),
            // スレッドの画面と同じく、所有者の投稿には名前を添えない。
            name: isHuman(thread.last_author) ? null : displayName(thread.last_author),
            excerpt: excerptOf(thread),
          },
    updated: thread.updated_at,
  };
}

/** 一致した語の前後を抜き出し、語を強調する。 */
function snippetOf(body: string, query: string): Node {
  const text = plainText(body);
  const fragment = document.createDocumentFragment();
  const i = text.toLowerCase().indexOf(query.toLowerCase());
  if (i < 0) {
    fragment.append(text.slice(0, 160));
    return fragment;
  }
  // 抜粋は1行に収めるので、一致した語が行の外へ押し出されないよう、前に置く文脈を短くする。
  const start = Math.max(0, i - 8);
  const mark = document.createElement("mark");
  mark.textContent = text.slice(i, i + query.length);
  fragment.append(start > 0 ? "…" : "", text.slice(start, i), mark, text.slice(i + query.length, i + query.length + 140));
  return fragment;
}

export function postRowDataOf(thread: ThreadSummary, post: Post, excerpt: string | Node = plainText(post.body)): ThreadRowData {
  return {
    title: titleOf(thread),
    icon: createThreadIcon(thread.id, iconOf(thread)),
    last: { avatar: createAvatar(post.author), name: isHuman(post.author) ? null : displayName(post.author), excerpt },
    updated: post.created_at,
  };
}

/** 検索で当たったスレッドの行。2行目と顔と時刻は、最後の投稿の代わりに当たった投稿のものにする。 */
export const hitRowDataOf = (thread: ThreadSummary, hit: Post, query: string): ThreadRowData => postRowDataOf(thread, hit, snippetOf(hit.body, query));

/**
 * 所有者の返事を待っているスレッド。エージェントは@名前で呼ばれたときだけ起きるので、
 * 開いていて最後の投稿がエージェントのものなら、所有者が書くまで話が止まっている。
 */
export const awaitsReply = (thread: ThreadSummary, me: string) =>
  thread.state === "open" && thread.last_author !== null && thread.last_author !== me;

/** 行に添える印。アーカイブしていればArchived、所有者の返事を待っていれば返事待ち。 */
export const markOf = (thread: ThreadSummary, me: string): ThreadRowMark | null =>
  thread.state === "archived" ? "archived" : awaitsReply(thread, me) ? "waiting" : null;

export const isUnread = (thread: ThreadSummary, me: string) =>
  thread.last_seq !== null && thread.last_author !== me && thread.last_seq > (thread.seen_seq ?? 0);

export const byUpdated = (a: ThreadSummary, b: ThreadSummary) => b.updated_at - a.updated_at;

export const RECENT_THREADS = 5;

export const recentThreads = (threads: readonly ThreadSummary[]): ThreadSummary[] =>
  threads
    .filter((t) => t.state === "open" && t.last_at !== null)
    .sort((a, b) => b.last_at! - a.last_at!)
    .slice(0, RECENT_THREADS);
