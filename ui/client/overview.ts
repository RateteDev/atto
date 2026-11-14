import type { ThreadRowData, ThreadRowMark } from "../components/ThreadRow";
import { relativeTime } from "./format";
import { plainText, titleOf } from "./posts";
import { createAvatar, displayName, isHuman } from "./profiles";
import type { ThreadState, ThreadSummary } from "./types";

/** スレッドの状態の呼び名。GitHubのIssueと同じ英語の方が、状態として一目で読める。 */
export const STATE_LABEL: Record<ThreadState, string> = { open: "Open", closed: "Closed" };

/** 最後の投稿の抜粋。投稿が最初の1つだけなら、題として見せる最初の行と重ねず、その続きを見せる。 */
function excerptOf(thread: ThreadSummary): string {
  const body = thread.last_body ?? "";
  if (thread.post_count > 1) return plainText(body);
  const lines = body.split("\n");
  const first = lines.findIndex((l) => l.trim() && !/^:{2,3}/.test(l.trim()));
  return plainText(lines.slice(first + 1).join("\n"));
}

/** 一覧のAPIが返す要約を、ダッシュボードと一覧の行に描く形へ直す。 */
export function rowDataOf(thread: ThreadSummary, now = Date.now()): ThreadRowData {
  return {
    title: titleOf(thread.first_body),
    last:
      thread.last_author === null
        ? null
        : {
            // スレッドの画面と同じく、所有者の投稿には名前を添えない。
            name: isHuman(thread.last_author) ? null : displayName(thread.last_author),
            avatar: createAvatar(thread.last_author),
            excerpt: excerptOf(thread),
          },
    updated: relativeTime(thread.updated_at, now),
  };
}

/**
 * 所有者の返事を待っているスレッド。エージェントは@名前で呼ばれたときだけ起きるので、
 * 開いていて最後の投稿がエージェントのものなら、所有者が書くまで話が止まっている。
 */
export const awaitsReply = (thread: ThreadSummary, me: string) =>
  thread.state === "open" && thread.last_author !== null && thread.last_author !== me;

/** 行に添える印。閉じていればClosed、所有者の返事を待っていれば返事待ち。 */
export const markOf = (thread: ThreadSummary, me: string): ThreadRowMark | null =>
  thread.state === "closed" ? "closed" : awaitsReply(thread, me) ? "waiting" : null;

export const byUpdated = (a: ThreadSummary, b: ThreadSummary) => b.updated_at - a.updated_at;
