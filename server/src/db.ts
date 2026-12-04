import type { Database } from "bun:sqlite";
import { type Callable, mentionedIds } from "@atto/shared/mentions";
import { type Cursor, PAGE_SIZE, type PageEnds } from "@atto/shared/paging";

export type Thread = { id: string; state: "open" | "archived"; tags: string[]; title: string | null; icon: string | null; created_by: string; created_at: number; updated_at: number };
export type Post = { thread_id: string; seq: number; author: string; author_name?: string; author_kind?: Participant["kind"]; body: string; created_at: number };
export type Participant = { id: string; kind: "owner" | "agent"; name: string; icon_sha256: string | null; time_zone: string | null; preferences: string };
export type ThreadSummary = Thread & { first_body: string | null; last_seq: number | null; seen_seq: number | null; last_at: number | null; last_author: string | null; last_body: string | null; post_count: number; authors: string[] };
export type Attachment = { id: string; uploader: string; name: string; mime: string; size: number | null; created_at: number };
export type Page = PageEnds & { posts: Post[] };

const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;

/** SQLiteは配列をJSONの文字列で返すので、配列に直す。 */
type Stored<T, K extends keyof T> = Omit<T, K> & Record<K, string>;
const parseList = (text: string) => JSON.parse(text) as string[];

/** 前後の空白を除き、空のものと重なりを落とす。 */
export const normalizeTags = (tags: readonly string[]) => [...new Set(tags.map((t) => t.trim()).filter(Boolean))];

export function createThread(db: Database, by: string, tags: readonly string[] = []): Thread {
  const now = Date.now();
  const t: Thread = { id: newId("th"), state: "open", tags: normalizeTags(tags), title: null, icon: null, created_by: by, created_at: now, updated_at: now };
  db.query("INSERT INTO threads (id, state, tags, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)").run(t.id, t.state, JSON.stringify(t.tags), t.created_by, t.created_at, t.updated_at);
  return t;
}

// 題の代わりに一覧や検索で見せる、スレッドの最初の投稿の冒頭。
const FIRST_BODY = `(SELECT substr(f.body, 1, 300) FROM posts f WHERE f.thread_id = t.id ORDER BY f.seq LIMIT 1)`;

/** スレッドの最初の発言の冒頭。通知に題として載せる。 */
export function firstBody(db: Database, threadId: string): string | null {
  return db.query<{ first_body: string | null }, [string]>(`SELECT ${FIRST_BODY} AS first_body FROM threads t WHERE t.id = ?`).get(threadId)?.first_body ?? null;
}

export function listThreads(db: Database, state: "open" | "archived" | "all"): ThreadSummary[] {
  const where = state === "all" ? "" : "WHERE t.state = ?1";
  const rows = db
    .query<Stored<ThreadSummary, "tags" | "authors">, string[]>(
      `SELECT t.*, ${FIRST_BODY} AS first_body, p.seq AS last_seq, p.created_at AS last_at, p.author AS last_author, substr(p.body, 1, 1000) AS last_body,
       (SELECT count(*) FROM posts WHERE thread_id = t.id) AS post_count,
       (SELECT seq FROM thread_seen WHERE thread_id = t.id) AS seen_seq,
       (SELECT json_group_array(DISTINCT a.author) FROM posts a WHERE a.thread_id = t.id) AS authors
     FROM threads t LEFT JOIN posts p ON p.thread_id = t.id AND p.seq = (SELECT max(l.seq) FROM posts l WHERE l.thread_id = t.id)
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

export function setThreadState(db: Database, id: string, state: "open" | "archived"): void {
  db.query("UPDATE threads SET state = ?1, updated_at = ?2 WHERE id = ?3 AND state != ?1").run(state, Date.now(), id);
}

export function deleteThread(db: Database, id: string): void {
  db.transaction(() => {
    const posts = "SELECT id FROM posts WHERE thread_id = ?1";
    db.query(`DELETE FROM post_reads WHERE post_id IN (${posts})`).run(id);
    db.query(`DELETE FROM prepared_posts WHERE post_id IN (${posts})`).run(id);
    db.query("DELETE FROM posts WHERE thread_id = ?").run(id);
    db.query("DELETE FROM waits WHERE thread_id = ?").run(id);
    db.query("DELETE FROM thread_seen WHERE thread_id = ?").run(id);
    db.query("DELETE FROM threads WHERE id = ?").run(id);
  })();
}

export function markSeen(db: Database, threadId: string): boolean {
  return db.query(
    "INSERT INTO thread_seen (thread_id, seq) SELECT ?1, max(seq) FROM posts WHERE thread_id = ?1 GROUP BY thread_id ON CONFLICT (thread_id) DO UPDATE SET seq = excluded.seq WHERE seq != excluded.seq",
  ).run(threadId).changes > 0;
}

export function setThreadTitle(db: Database, id: string, title: string | null): void {
  db.query("UPDATE threads SET title = ? WHERE id = ?").run(title, id);
}

export function setThreadIcon(db: Database, id: string, icon: string | null): void {
  db.query("UPDATE threads SET icon = ? WHERE id = ?").run(icon, id);
}

export type AddPostResult = { post: Post } | { conflict: number };

export function addPost(db: Database, threadId: string, author: string, body: string, noSelfPostAfter?: number): AddPostResult {
  const now = Date.now();
  return db.transaction((): AddPostResult => {
    if (noSelfPostAfter !== undefined) {
      const existing = db
        .query<{ seq: number }, [string, string, number]>("SELECT seq FROM posts WHERE thread_id = ?1 AND author = ?2 AND seq > ?3 ORDER BY seq DESC LIMIT 1")
        .get(threadId, author, noSelfPostAfter);
      if (existing) return { conflict: existing.seq };
    }
    const row = db
      .query<{ seq: number }, [string, string, string, number]>(
        "INSERT INTO posts (thread_id, seq, author, body, created_at) VALUES (?1, (SELECT coalesce(max(seq), 0) + 1 FROM posts WHERE thread_id = ?1), ?2, ?3, ?4) RETURNING seq",
      )
      .get(threadId, author, body, now);
    db.query("UPDATE threads SET updated_at = ? WHERE id = ?").run(now, threadId);
    return { post: { thread_id: threadId, seq: row!.seq, author, body, created_at: now } };
  })();
}

const AUTHOR_NAME = "(SELECT name FROM participants WHERE id = p.author) AS author_name, (SELECT kind FROM participants WHERE id = p.author) AS author_kind";
const POST_COLUMNS = "p.thread_id, p.seq, p.author, p.body, p.created_at";
const POST_ID = "(SELECT id FROM posts WHERE thread_id = ? AND seq = ?)";

export function getPost(db: Database, threadId: string, seq: number): Post | null {
  return db.query<Post, [string, number]>(`SELECT ${POST_COLUMNS}, ${AUTHOR_NAME} FROM posts p WHERE p.thread_id = ? AND p.seq = ?`).get(threadId, seq);
}

export type EditRefusal = "missing" | "forbidden" | "read" | "archived";

/**
 * 所有者が自分の投稿の本文を書き換える。誰かが読んだ投稿と、アーカイブしたスレッドの投稿は直さない。
 * 読んだ記録の確認と書き換えを1つのSQLで行うので、直すのと読まれるのが同時に起きても、読まれた投稿は直らない。
 * 呼びかける相手が変わらないことは、呼ぶ側が shared/mentions.ts で確かめてから呼ぶ。
 */
export function editPost(db: Database, threadId: string, seq: number, by: string, body: string): { post: Post } | { refused: EditRefusal } {
  const r = db
    .query(
      `UPDATE posts SET body = ?1 WHERE seq = ?2 AND thread_id = ?3 AND author = ?4
       AND (SELECT kind FROM participants WHERE id = ?4) = 'owner'
       AND NOT EXISTS (SELECT 1 FROM post_reads WHERE post_id = posts.id)
       AND (SELECT state FROM threads WHERE id = ?3) = 'open'`,
    )
    .run(body, seq, threadId, by);
  const post = getPost(db, threadId, seq);
  if (r.changes > 0 && post) return { post };
  if (!post) return { refused: "missing" };
  if (post.author !== by || post.author_kind !== "owner") return { refused: "forbidden" };
  return { refused: isRead(db, threadId, seq) ? "read" : "archived" };
}

/** 誰かが読んだ投稿か。 */
export function isRead(db: Database, threadId: string, seq: number): boolean {
  return db.query(`SELECT 1 AS n FROM post_reads WHERE post_id = ${POST_ID}`).get(threadId, seq) !== null;
}

export function readPage(db: Database, threadId: string, { before, after, limit }: Cursor = {}): Page {
  const pageSize = limit ?? PAGE_SIZE;
  const forward = after !== undefined;
  const bound = forward ? "AND p.seq > ?2" : before !== undefined ? "AND p.seq < ?2" : "";
  const limitParam = forward || before !== undefined ? "?3" : "?2";
  const args: (string | number)[] = [threadId, ...(forward ? [after] : before !== undefined ? [before] : []), pageSize];
  const posts = db
    .query<Post, (string | number)[]>(`SELECT ${POST_COLUMNS}, ${AUTHOR_NAME} FROM posts p WHERE p.thread_id = ?1 ${bound} ORDER BY p.seq ${forward ? "ASC" : "DESC"} LIMIT ${limitParam}`)
    .all(...args);
  if (!forward) posts.reverse();
  const exists = (condition: string, seq: number) => db.query(`SELECT 1 AS n FROM posts WHERE thread_id = ? AND seq ${condition} ? LIMIT 1`).get(threadId, seq) !== null;
  const first = posts[0]?.seq ?? (forward ? after! + 1 : (before ?? 1));
  const last = posts.at(-1)?.seq ?? (forward ? after! : (before ?? 1) - 1);
  return { posts, has_older: exists("<", first), has_newer: exists(">", last) };
}

export type Read = { seq: number; participant: string; read_at: number };

/**
 * 渡した投稿を participant が読んだと記録する。自分の投稿は除き、前に読んだ投稿は最初に読んだ時刻を残す。
 * 新しく記録した投稿があれば true を返す。
 */
export function markRead(db: Database, participant: string, threadId: string, posts: readonly Post[]): boolean {
  const seqs = posts.filter((p) => p.author !== participant).map((p) => p.seq);
  if (seqs.length === 0) return false;
  const r = db
    .query("INSERT OR IGNORE INTO post_reads (post_id, participant, read_at) SELECT id, ?, ? FROM posts WHERE thread_id = ? AND seq IN (SELECT value FROM json_each(?))")
    .run(participant, Date.now(), threadId, JSON.stringify(seqs));
  return r.changes > 0;
}

export function readsOf(db: Database, threadId: string, from = 1): Read[] {
  return db
    .query<Read, [string, number]>("SELECT p.seq, r.participant, r.read_at FROM post_reads r JOIN posts p ON p.id = r.post_id WHERE p.thread_id = ? AND p.seq >= ? ORDER BY r.read_at, r.participant")
    .all(threadId, from);
}

/** 描画準備を試す権利を取る。すでに試した投稿なら false を返し、同じ投稿を二度準備しない。 */
export function claimPreparation(db: Database, threadId: string, seq: number): boolean {
  return db.query(`INSERT OR IGNORE INTO prepared_posts (post_id, prepared, attempted_at) VALUES (${POST_ID}, NULL, ?)`).run(threadId, seq, Date.now()).changes > 0;
}

export function savePrepared(db: Database, threadId: string, seq: number, prepared: string): void {
  db.query(`UPDATE prepared_posts SET prepared = ? WHERE post_id = ${POST_ID}`).run(prepared, threadId, seq);
}

export function unpreparedPosts(db: Database, owner: string): { thread_id: string; seq: number; author: string; body: string }[] {
  return db
    .query<{ thread_id: string; seq: number; author: string; body: string }, [string]>(
      "SELECT p.thread_id, p.seq, p.author, p.body FROM posts p LEFT JOIN prepared_posts d ON d.post_id = p.id WHERE d.post_id IS NULL AND p.author != ? ORDER BY p.id DESC",
    )
    .all(owner);
}

/** 投稿ごとの描画準備。試していない投稿は含まず、試して失敗した投稿は null になる。 */
export function readPrepared(db: Database, threadId: string, seqs: number[]): Map<number, string | null> {
  if (seqs.length === 0) return new Map();
  const rows = db
    .query<{ seq: number; prepared: string | null }, [string, string]>(
      "SELECT p.seq, d.prepared FROM prepared_posts d JOIN posts p ON p.id = d.post_id WHERE p.thread_id = ? AND p.seq IN (SELECT value FROM json_each(?))",
    )
    .all(threadId, JSON.stringify(seqs));
  return new Map(rows.map((row) => [row.seq, row.prepared]));
}

export function callables(db: Database): Callable[] {
  return listParticipants(db).map(({ id, name, kind }) => ({ id, name, kind }));
}

export type MentionPlace = { seq: number; thread_id: string };
export function unreadMentions(db: Database, me: string, threadId?: string): MentionPlace[] {
  const owner = "(SELECT kind FROM participants WHERE id = ?1) = 'owner' AND p.body LIKE '%@owner%'";
  const query = db.query<MentionPlace & { body: string }, string[]>(
    `SELECT p.seq, p.thread_id, p.body FROM posts p JOIN participants m ON m.id = ?1
     WHERE p.author != ?1 AND (p.body LIKE '%@' || m.name || '%' OR (${owner}))
     AND NOT EXISTS (SELECT 1 FROM post_reads r WHERE r.post_id = p.id AND r.participant = ?1)
     ${threadId ? "AND p.thread_id = ?2" : ""} ORDER BY p.id`,
  );
  const rows = threadId ? query.all(me, threadId) : query.all(me);
  if (rows.length === 0) return [];
  const names = callables(db);
  return rows
    .filter((r) => mentionedIds(r.body, names).includes(me))
    .slice(0, PAGE_SIZE)
    .map(({ seq, thread_id }) => ({ seq, thread_id }));
}

/** 名前を持つ参加者。呼びかけと同じく英字の大小を区別せずに比べる。 */
export function participantNamed(db: Database, name: string): Participant | null {
  const key = name.toLowerCase();
  return listParticipants(db).find((p) => p.name.toLowerCase() === key) ?? null;
}

/** 語の探し方。3文字以上は trigram の索引（MATCH）で、2文字以下は索引を使わず部分一致で探す。 */
function searchTerm(term: string): { trigram: boolean; arg: string } {
  const trigram = [...term].length >= 3;
  return { trigram, arg: trigram ? `"${term.replaceAll('"', '""')}"` : term };
}

export function searchPosts(
  db: Database,
  q: string,
  threadId: string,
  options: { before?: number; authorId?: string; limit?: number } = {},
): { posts: Post[]; has_older: boolean } {
  const term = q.trim();
  if (!term && !options.authorId) return { posts: [], has_older: false };
  const pageSize = options.limit ?? PAGE_SIZE;
  const conditions: string[] = ["p.thread_id = ?"];
  const args: (string | number)[] = [threadId];
  if (options.authorId) {
    conditions.push("p.author = ?");
    args.push(options.authorId);
  }
  if (term) {
    const { trigram, arg } = searchTerm(term);
    conditions.push(trigram ? "p.id IN (SELECT rowid FROM posts_fts WHERE posts_fts MATCH ?)" : "p.body LIKE '%' || ? || '%'");
    args.push(arg);
  }
  if (options.before !== undefined) {
    conditions.push("p.seq < ?");
    args.push(options.before);
  }
  args.push(pageSize + 1);
  const rows = db
    .query<Post, (string | number)[]>(`SELECT ${POST_COLUMNS}, ${AUTHOR_NAME} FROM posts p WHERE ${conditions.join(" AND ")} ORDER BY p.seq DESC LIMIT ?`)
    .all(...args);
  return { posts: rows.slice(0, pageSize).reverse(), has_older: rows.length > pageSize };
}

/**
 * 本文に語を含むスレッドと、その中で一番新しく当たった投稿。画面の一覧はスレッドを単位に並べるので、投稿の当たりをスレッドごとにまとめる。
 */
export function searchThreads(db: Database, q: string): Post[] {
  const term = q.trim();
  if (!term) return [];
  const { trigram, arg } = searchTerm(term);
  const matched = trigram
    ? "SELECT p.thread_id, max(p.id) AS id FROM posts_fts f JOIN posts p ON p.id = f.rowid WHERE posts_fts MATCH ?1 GROUP BY p.thread_id"
    : "SELECT thread_id, max(id) AS id FROM posts WHERE body LIKE '%' || ?1 || '%' GROUP BY thread_id";
  return db.query<Post, [string]>(`SELECT ${POST_COLUMNS} FROM (${matched}) m JOIN posts p ON p.id = m.id ORDER BY p.id DESC LIMIT 200`).all(arg);
}

export function createAttachment(db: Database, uploader: string, name: string, mime: string): Attachment {
  const a: Attachment = { id: newId("at"), uploader, name, mime, size: null, created_at: Date.now() };
  db.query("INSERT INTO attachments (id, uploader, name, mime, size, created_at) VALUES (?, ?, ?, ?, NULL, ?)").run(a.id, a.uploader, a.name, a.mime, a.created_at);
  return a;
}

export function getAttachment(db: Database, id: string): Attachment | null {
  return db.query<Attachment, [string]>("SELECT * FROM attachments WHERE id = ?").get(id);
}

export function finishUpload(db: Database, id: string, size: number): void {
  db.query("UPDATE attachments SET size = ? WHERE id = ?").run(size, id);
}

const PARTICIPANT_COLUMNS = "id, kind, name, icon_sha256, time_zone, preferences";

export function listParticipants(db: Database): Participant[] {
  return db.query<Participant, []>(`SELECT ${PARTICIPANT_COLUMNS} FROM participants ORDER BY created_at`).all();
}

export function getParticipant(db: Database, id: string): Participant | null {
  return db.query<Participant, [string]>(`SELECT ${PARTICIPANT_COLUMNS} FROM participants WHERE id = ?`).get(id);
}

/** 初めてその名前で繋いだエージェントを参加者にする。 */
export function createAgent(db: Database, name: string): Participant {
  return db.query<Participant, [string, string, number]>(`INSERT INTO participants (id, kind, name, created_at) VALUES (?, 'agent', ?, ?) RETURNING ${PARTICIPANT_COLUMNS}`).get(newId("pt"), name, Date.now())!;
}

export function renameParticipant(db: Database, id: string, name: string): void {
  db.query("UPDATE participants SET name = ? WHERE id = ?").run(name, id);
}

export function setTimeZone(db: Database, id: string, timeZone: string): void {
  db.query("UPDATE participants SET time_zone = ? WHERE id = ?").run(timeZone, id);
}

export function setPreferences(db: Database, id: string, preferences: string): void {
  db.query("UPDATE participants SET preferences = ? WHERE id = ?").run(preferences, id);
}

export function ownerProfile(db: Database): { name: string; time_zone: string; preferences: string } {
  const owner = getParticipant(db, "owner")!;
  return { name: owner.name, time_zone: owner.time_zone ?? new Intl.DateTimeFormat().resolvedOptions().timeZone, preferences: owner.preferences };
}

/** アイコンの画像の種類。画像を返すときの Content-Type になる。 */
export function iconMime(db: Database, id: string): string | null {
  return db.query<{ icon_mime: string | null }, [string]>("SELECT icon_mime FROM participants WHERE id = ?").get(id)?.icon_mime ?? null;
}

export function setParticipantIcon(db: Database, id: string, sha256: string, mime: string): void {
  db.query("UPDATE participants SET icon_sha256 = ?, icon_mime = ? WHERE id = ?").run(sha256, mime, id);
}

export function forgetPreparedExcept(db: Database, version: string): number {
  return db.query("DELETE FROM prepared_posts WHERE prepared IS NULL OR json_extract(prepared, '$.version') IS NOT ?").run(version).changes;
}
