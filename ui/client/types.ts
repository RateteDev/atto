import type { PreparedBody } from "../article/prepare";

export type Post = { seq: number; thread_id: string; author: string; body: string; created_at: number; prepared?: PreparedBody | null };
export type ThreadState = "open" | "closed";
export type Thread = { id: string; state: ThreadState; tags: string[] };
export type ThreadSummary = Thread & { updated_at: number; first_body: string | null; last_author: string | null; last_body: string | null; post_count: number; authors: string[] };
/** 投稿を読んだ参加者と、最初に読んだ時刻。 */
export type Read = { seq: number; participant: string; read_at: number };
export type Me = { id: string; name: string; session: "client" | "browser" | "agent" | "api_key" };
export type LoginRequest = { id: string; kind: "browser" | "agent"; name: string; approved: boolean; created_at: number };
export type Environment = { id: string; kind: "browser" | "agent" | "api_key"; name: string; participant_id: string; created_at: number; last_used_at: number; stale: boolean };
export type Profile = { id: string; kind: "owner" | "agent"; name: string; icon_url: string | null };
