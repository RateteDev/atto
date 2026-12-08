import type { PageEnds } from "@atto/shared/paging";
import type { PreparedBody } from "@atto/article/prepare";

export type Post = { seq: number; thread_id: string; author: string; body: string; created_at: number; prepared?: PreparedBody | null };
export type ThreadState = "open" | "archived";
export type Thread = { id: string; state: ThreadState; tags: string[]; title: string | null; icon: string | null };
export type ThreadPage = PageEnds & { thread: Thread; posts: Post[] };
export type ThreadSummary = Thread & { updated_at: number; first_body: string | null; last_seq: number | null; seen_seq: number | null; last_at: number | null; last_author: string | null; last_body: string | null; post_count: number; authors: string[] };
/** 投稿を読んだ参加者と、最初に読んだ時刻。 */
export type Read = { seq: number; participant: string; read_at: number };
export type Me = { id: string; name: string; voice_enabled?: boolean };
/** 発行したAPIキー。label は一覧でキーを見分けるための札である。 */
export type ApiKey = { id: string; label: string; created_at: number; last_used_at: number; stale: boolean };
export type Profile = { id: string; kind: "owner" | "agent"; name: string; icon_url: string | null; time_zone?: string; preferences?: string };
