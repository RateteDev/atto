import type { PreparedBody } from "../article/prepare";

export type Post = { seq: number; thread_id: string; author: string; body: string; created_at: number; prepared?: PreparedBody | null };
export type ThreadState = "open" | "closed";
export type Thread = { id: string; state: ThreadState; tags: string[] };
/** last_seq・last_author・last_body は、連携からの知らせを除いた最後の発言のもの。 */
export type ThreadSummary = Thread & { updated_at: number; first_body: string | null; last_seq: number | null; last_author: string | null; last_body: string | null; post_count: number; authors: string[] };
/** 投稿を読んだ参加者と、最初に読んだ時刻。 */
export type Read = { seq: number; participant: string; read_at: number };
export type Me = { id: string; name: string; session: "client" | "browser" | "agent" | "api_key" };
export type LoginRequest = { id: string; kind: "browser" | "agent"; name: string; approved: boolean; created_at: number };
export type Environment = { id: string; kind: "browser" | "agent" | "api_key"; name: string; participant_id: string; created_at: number; last_used_at: number; stale: boolean };
export type Profile = { id: string; kind: "owner" | "agent" | "system"; name: string; icon_url: string | null };
/** 外の連携。知らせる先へ1回だけ送った結果を、最後の1件だけ持つ。 */
export type Integration = {
  id: string;
  participant_id: string;
  name: string;
  url: string;
  last_result: "delivered" | "failed" | null;
  last_detail: string | null;
  last_sent_at: number | null;
  created_at: number;
};
