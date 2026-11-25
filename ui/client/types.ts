import type { PreparedBody } from "../article/prepare";

/** notice が1の投稿は、エージェントの側の仕組みからの1行の知らせで、参加者の発言ではない。 */
export type Post = { seq: number; thread_id: string; author: string; notice: 0 | 1; body: string; created_at: number; prepared?: PreparedBody | null };
export type ThreadState = "open" | "closed";
export type Thread = { id: string; state: ThreadState; tags: string[] };
/** last_seq・last_author・last_body は、知らせを除いた最後の発言のもの。 */
export type ThreadSummary = Thread & { updated_at: number; first_body: string | null; last_seq: number | null; last_author: string | null; last_body: string | null; post_count: number; authors: string[] };
/** 投稿を読んだ参加者と、最初に読んだ時刻。 */
export type Read = { seq: number; participant: string; read_at: number };
export type Me = { id: string; name: string };
/** 発行したAPIキー。name はそのキーで繋ぐエージェントの名前である。 */
export type ApiKey = { id: string; name: string; participant_id: string; created_at: number; last_used_at: number; stale: boolean };
export type Profile = { id: string; kind: "owner" | "agent"; name: string; icon_url: string | null };
