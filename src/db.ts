import type { Database } from "bun:sqlite";
import { mentionedNames } from "../shared/mentions";

export type Thread = { id: string; state: "open" | "closed"; tags: string[]; created_by: string; created_at: number; updated_at: number };
/** notice が1の投稿は、エージェントの側の仕組みからの1行の知らせで、参加者の発言ではない。 */
export type Post = { seq: number; thread_id: string; author: string; author_name?: string; author_kind?: Participant["kind"]; notice: 0 | 1; body: string; created_at: number };
export type Participant = { id: string; kind: "owner" | "agent"; name: string; icon: string | null; profile_set: 0 | 1 };
export type ThreadSummary = Thread & { first_body: string | null; last_seq: number | null; last_author: string | null; last_body: string | null; post_count: number; authors: string[] };
export type Attachment = { id: string; thread_id: string; uploader: string; name: string; mime: string; size: number | null; created_at: number };

const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;

/** SQLiteは配列をJSONの文字列で返すので、配列に直す。 */
type Stored<T, K extends keyof T> = Omit<T, K> & Record<K, string>;
const parseList = (text: string) => JSON.parse(text) as string[];

/** 前後の空白を除き、空のものと重なりを落とす。 */
export const normalizeTags = (tags: readonly string[]) => [...new Set(tags.map((t) => t.trim()).filter(Boolean))];

export function createThread(db: Database, by: string, tags: readonly string[] = []): Thread {
  const now = Date.now();
  const t: Thread = { id: newId("th"), state: "open", tags: normalizeTags(tags), created_by: by, created_at: now, updated_at: now };
  db.query("INSERT INTO threads (id, state, tags, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)").run(t.id, t.state, JSON.stringify(t.tags), t.created_by, t.created_at, t.updated_at);
  return t;
}

// 知らせは会話の中身ではないので、題・最後の発言・書き手・呼びかけには数えない。alias は posts の別名である。
const spoken = (alias: string) => `${alias}.notice = 0`;

// 題の代わりに一覧や検索で見せる、スレッドの最初の投稿の冒頭。
const FIRST_BODY = `(SELECT substr(f.body, 1, 300) FROM posts f WHERE f.thread_id = t.id AND ${spoken("f")} ORDER BY f.seq LIMIT 1)`;

/** スレッドの最初の発言の冒頭。通知に題として載せる。 */
export function firstBody(db: Database, threadId: string): string | null {
  return db.query<{ first_body: string | null }, [string]>(`SELECT ${FIRST_BODY} AS first_body FROM threads t WHERE t.id = ?`).get(threadId)?.first_body ?? null;
}

export function listThreads(db: Database, state: "open" | "closed" | "all"): ThreadSummary[] {
  const where = state === "all" ? "" : "WHERE t.state = ?1";
  const rows = db
    .query<Stored<ThreadSummary, "tags" | "authors">, string[]>(
      `SELECT t.*, ${FIRST_BODY} AS first_body, p.seq AS last_seq, p.author AS last_author, substr(p.body, 1, 1000) AS last_body,
       (SELECT count(*) FROM posts WHERE thread_id = t.id) AS post_count,
       (SELECT json_group_array(DISTINCT a.author) FROM posts a WHERE a.thread_id = t.id AND ${spoken("a")}) AS authors
     FROM threads t LEFT JOIN posts p ON p.seq = (SELECT max(l.seq) FROM posts l WHERE l.thread_id = t.id AND ${spoken("l")})
     ${where} ORDER BY t.updated_at DESC LIMIT 200`,
    )
    .all(...(state === "all" ? [] : [state]));
  return rows.map((row) => ({ ...row, tags: parseList(row.tags), authors: parseList(row.authors) }));
}

export function getThread(db: Database, id: string): Thread | null {
  const row = db.query<Stored<Thread, "tags">, [string]>("SELECT * FROM threads WHERE id = ?").get(id);
  return row && { ...row, tags: parseList(row.tags) };
}

/** タグを渡したものに置き換える。一覧は更新の新しい順で、タグを直しただけでは話が進んでいないので、updated_at は動かさない。 */
export function setThreadTags(db: Database, id: string, tags: readonly string[]): string[] {
  const next = normalizeTags(tags);
  db.query("UPDATE threads SET tags = ? WHERE id = ?").run(JSON.stringify(next), id);
  return next;
}

export function setThreadState(db: Database, id: string, state: "open" | "closed"): void {
  db.query("UPDATE threads SET state = ?1, updated_at = ?2 WHERE id = ?3 AND state != ?1").run(state, Date.now(), id);
}

export function addPost(db: Database, threadId: string, author: string, body: string): Post {
  const now = Date.now();
  const seq = db.transaction(() => {
    const row = db.query<{ seq: number }, [string, string, string, number]>("INSERT INTO posts (thread_id, author, body, created_at) VALUES (?, ?, ?, ?) RETURNING seq").get(threadId, author, body, now);
    db.query("UPDATE threads SET updated_at = ? WHERE id = ?").run(now, threadId);
    return row!.seq;
  })();
  return { seq, thread_id: threadId, author, notice: 0, body, created_at: now };
}

/** 1件の投稿。書き手の名前と種類を添える。 */
export function getPost(db: Database, seq: number): Post | null {
  return db.query<Post, [number]>(`SELECT p.*, ${AUTHOR_NAME} FROM posts p WHERE p.seq = ?`).get(seq);
}

export type EditRefusal = "missing" | "forbidden" | "read" | "closed";

/**
 * 所有者が自分の投稿の本文を書き換える。誰かが読んだ投稿と、閉じたスレッドの投稿は直さない。
 * 読んだ記録の確認と書き換えを1つのSQLで行うので、直すのと読まれるのが同時に起きても、読まれた投稿は直らない。
 * 呼びかける相手が変わらないことは、呼ぶ側が shared/mentions.ts で確かめてから呼ぶ。
 */
export function editPost(db: Database, threadId: string, seq: number, by: string, body: string): { post: Post } | { refused: EditRefusal } {
  const r = db
    .query(
      `UPDATE posts SET body = ?1 WHERE seq = ?2 AND thread_id = ?3 AND author = ?4
       AND (SELECT kind FROM participants WHERE id = ?4) = 'owner'
       AND NOT EXISTS (SELECT 1 FROM post_reads WHERE seq = ?2)
       AND (SELECT state FROM threads WHERE id = ?3) = 'open'`,
    )
    .run(body, seq, threadId, by);
  const post = getPost(db, seq);
  if (r.changes > 0 && post) return { post };
  if (!post || post.thread_id !== threadId) return { refused: "missing" };
  if (post.author !== by || post.author_kind !== "owner") return { refused: "forbidden" };
  return { refused: isRead(db, seq) ? "read" : "closed" };
}

/** 誰かが読んだ投稿か。 */
export function isRead(db: Database, seq: number): boolean {
  return db.query("SELECT 1 AS n FROM post_reads WHERE seq = ?").get(seq) !== null;
}

/** 1行の知らせを投稿する。話は進んでいないので、一覧の並びを決める updated_at は動かさない。 */
export function addNotice(db: Database, threadId: string, author: string, text: string): Post {
  const now = Date.now();
  const r = db.query<{ seq: number }, [string, string, string, number]>("INSERT INTO posts (thread_id, author, notice, body, created_at) VALUES (?, ?, 1, ?, ?) RETURNING seq").get(threadId, author, text, now);
  return { seq: r!.seq, thread_id: threadId, author, notice: 1, body: text, created_at: now };
}

export function readPosts(db: Database, threadId: string, after: number, limit = 200): Post[] {
  return db.query<Post, [string, number, number]>(`SELECT p.*, ${AUTHOR_NAME} FROM posts p WHERE p.thread_id = ? AND p.seq > ? ORDER BY p.seq LIMIT ?`).all(threadId, after, limit);
}

export type Read = { seq: number; participant: string; read_at: number };

/**
 * 渡した投稿を participant が読んだと記録する。自分の投稿は除き、前に読んだ投稿は最初に読んだ時刻を残す。
 * 新しく記録した投稿があれば true を返す。
 */
export function markRead(db: Database, participant: string, posts: readonly Post[]): boolean {
  const seqs = posts.filter((p) => p.author !== participant).map((p) => p.seq);
  if (seqs.length === 0) return false;
  const r = db.query("INSERT OR IGNORE INTO post_reads (seq, participant, read_at) SELECT value, ?, ? FROM json_each(?)").run(participant, Date.now(), JSON.stringify(seqs));
  return r.changes > 0;
}

/** スレッドの投稿を読んだ記録。読んだ順に並べる。 */
export function readsOf(db: Database, threadId: string): Read[] {
  return db.query<Read, [string]>("SELECT r.seq, r.participant, r.read_at FROM post_reads r JOIN posts p ON p.seq = r.seq WHERE p.thread_id = ? ORDER BY r.read_at, r.participant").all(threadId);
}

/** 描画準備を試す権利を取る。すでに試した投稿なら false を返し、同じ投稿を二度準備しない。 */
export function claimPreparation(db: Database, seq: number): boolean {
  return db.query("INSERT OR IGNORE INTO prepared_posts (seq, prepared, attempted_at) VALUES (?, NULL, ?)").run(seq, Date.now()).changes > 0;
}

export function savePrepared(db: Database, seq: number, prepared: string): void {
  db.query("UPDATE prepared_posts SET prepared = ? WHERE seq = ?").run(prepared, seq);
}

/** 投稿ごとの描画準備。試していない投稿は含まず、試して失敗した投稿は null になる。 */
export function readPrepared(db: Database, seqs: number[]): Map<number, string | null> {
  if (seqs.length === 0) return new Map();
  const rows = db.query<{ seq: number; prepared: string | null }, [string]>("SELECT seq, prepared FROM prepared_posts WHERE seq IN (SELECT value FROM json_each(?))").all(JSON.stringify(seqs));
  return new Map(rows.map((row) => [row.seq, row.prepared]));
}

export function latestSeq(db: Database): number {
  return db.query<{ seq: number }, []>("SELECT coalesce(max(seq), 0) AS seq FROM posts").get()?.seq ?? 0;
}

// エージェントが投稿を読むとき、書き手のIDだけでは誰か分からないので、今の名前と種類を添える。
const AUTHOR_NAME = "(SELECT name FROM participants WHERE id = p.author) AS author_name, (SELECT kind FROM participants WHERE id = p.author) AS author_kind";

/** 呼びかけられる名前。 */
export function callableNames(db: Database): string[] {
  return listParticipants(db).map((p) => p.name);
}

// 参加者を呼んだ新しい投稿の場所。本文は渡さず、呼ばれた側が read_thread で読みに行く。自分への呼びかけは数えない。
// SQLでは名前を含む投稿までを絞り、呼びかけかどうかは画面と同じ判定（shared/mentions.ts）で決める。
export type Mention = { seq: number; thread_id: string };
export function mentionsFor(db: Database, me: string, after: number, threadId?: string): Mention[] {
  const query = db.query<Mention & { body: string; name: string }, (string | number)[]>(
    `SELECT p.seq, p.thread_id, p.body, m.name FROM posts p JOIN participants m ON m.id = ?2
     WHERE p.seq > ?1 AND p.author != ?2 AND ${spoken("p")} AND p.body LIKE '%@' || m.name || '%' ${threadId ? "AND p.thread_id = ?3" : ""}
     ORDER BY p.seq LIMIT 200`,
  );
  const rows = threadId ? query.all(after, me, threadId) : query.all(after, me);
  if (rows.length === 0) return [];
  const names = callableNames(db);
  return rows
    .filter((r) => mentionedNames(r.body, names).includes(r.name))
    .slice(0, 50)
    .map(({ seq, thread_id }) => ({ seq, thread_id }));
}

/** 名前を持つ参加者。呼びかけと同じく英字の大小を区別せずに比べる。 */
export function participantNamed(db: Database, name: string): Participant | null {
  const key = name.toLowerCase();
  return listParticipants(db).find((p) => p.name.toLowerCase() === key) ?? null;
}

// 3文字以上は trigram の索引で、2文字以下は索引を使わずに探す。
export function search(db: Database, q: string): (Post & { first_body: string | null })[] {
  const term = q.trim();
  if (!term) return [];
  const sql =
    [...term].length >= 3
      ? `SELECT p.*, ${FIRST_BODY} AS first_body FROM posts_fts f JOIN posts p ON p.seq = f.rowid JOIN threads t ON t.id = p.thread_id
         WHERE posts_fts MATCH ?1 ORDER BY p.seq DESC LIMIT 50`
      : `SELECT p.*, ${FIRST_BODY} AS first_body FROM posts p JOIN threads t ON t.id = p.thread_id WHERE p.body LIKE '%' || ?1 || '%' ORDER BY p.seq DESC LIMIT 50`;
  const arg = [...term].length >= 3 ? `"${term.replaceAll('"', '""')}"` : term;
  return db.query<Post & { first_body: string | null }, [string]>(sql).all(arg);
}

/**
 * 本文に語を含むスレッドと、その中で一番新しく当たった投稿。画面の一覧はスレッドを単位に並べるので、投稿の当たりをスレッドごとにまとめる。
 * 3文字以上は trigram の索引で、2文字以下は索引を使わずに探す。
 */
export function searchThreads(db: Database, q: string): Post[] {
  const term = q.trim();
  if (!term) return [];
  const trigram = [...term].length >= 3;
  const matched = trigram
    ? "SELECT p.thread_id, max(p.seq) AS seq FROM posts_fts f JOIN posts p ON p.seq = f.rowid WHERE posts_fts MATCH ?1 GROUP BY p.thread_id"
    : "SELECT thread_id, max(seq) AS seq FROM posts WHERE body LIKE '%' || ?1 || '%' GROUP BY thread_id";
  const arg = trigram ? `"${term.replaceAll('"', '""')}"` : term;
  return db.query<Post, [string]>(`SELECT p.* FROM (${matched}) m JOIN posts p ON p.seq = m.seq ORDER BY p.seq DESC LIMIT 200`).all(arg);
}

export function createAttachment(db: Database, threadId: string, uploader: string, name: string, mime: string): Attachment & { upload_token: string } {
  const a = { id: newId("at"), thread_id: threadId, uploader, name, mime, size: null, created_at: Date.now(), upload_token: crypto.randomUUID() };
  db.query("INSERT INTO attachments (id, thread_id, uploader, name, mime, size, upload_token, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?)").run(a.id, a.thread_id, a.uploader, a.name, a.mime, a.upload_token, a.created_at);
  return a;
}

export function getAttachment(db: Database, id: string): (Attachment & { upload_token: string | null }) | null {
  return db.query<Attachment & { upload_token: string | null }, [string]>("SELECT * FROM attachments WHERE id = ?").get(id);
}

export function finishUpload(db: Database, id: string, size: number): void {
  db.query("UPDATE attachments SET size = ?, upload_token = NULL WHERE id = ?").run(size, id);
}

export function listParticipants(db: Database): Participant[] {
  return db.query<Participant, []>("SELECT id, kind, name, icon, profile_set FROM participants ORDER BY created_at").all();
}

export function getParticipant(db: Database, id: string): Participant | null {
  return db.query<Participant, [string]>("SELECT id, kind, name, icon, profile_set FROM participants WHERE id = ?").get(id);
}

export function markProfileSet(db: Database, id: string): void {
  db.query("UPDATE participants SET profile_set = 1 WHERE id = ?").run(id);
}

export function renameParticipant(db: Database, id: string, name: string): void {
  db.query("UPDATE participants SET name = ? WHERE id = ?").run(name, id);
}

/** アイコンの画像の種類。画像を返すときの Content-Type になる。 */
export function iconMime(db: Database, id: string): string | null {
  return db.query<{ icon_mime: string | null }, [string]>("SELECT icon_mime FROM participants WHERE id = ?").get(id)?.icon_mime ?? null;
}

// icon は画像の置き場ではなく版の印で、画像を替えるたびに変えて、画面の読み込み直しを促す。
export function setParticipantIcon(db: Database, id: string, version: string, mime: string): void {
  db.query("UPDATE participants SET icon = ?, icon_mime = ? WHERE id = ?").run(version, mime, id);
}
