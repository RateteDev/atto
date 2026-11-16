import { mentionedNames } from "../shared/mentions";

export type Thread = { id: string; state: "open" | "closed"; tags: string[]; created_by: string; created_at: number; updated_at: number };
export type Post = { seq: number; thread_id: string; author: string; author_name?: string; author_kind?: Participant["kind"]; body: string; created_at: number };
export type Participant = { id: string; kind: "owner" | "agent" | "system"; name: string; icon: string | null };
export type ThreadSummary = Thread & { first_body: string | null; last_seq: number | null; last_author: string | null; last_body: string | null; post_count: number; authors: string[] };
export type Attachment = { id: string; thread_id: string; uploader: string; name: string; mime: string; size: number | null; created_at: number };

const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;

/** D1は配列をJSONの文字列で返すので、配列に直す。 */
type Stored<T, K extends keyof T> = Omit<T, K> & Record<K, string>;
const parseList = (text: string) => JSON.parse(text) as string[];

/** 前後の空白を除き、空のものと重なりを落とす。 */
export const normalizeTags = (tags: readonly string[]) => [...new Set(tags.map((t) => t.trim()).filter(Boolean))];

export async function createThread(db: D1Database, by: string, tags: readonly string[] = []): Promise<Thread> {
  const now = Date.now();
  const t: Thread = { id: newId("th"), state: "open", tags: normalizeTags(tags), created_by: by, created_at: now, updated_at: now };
  await db.prepare("INSERT INTO threads (id, state, tags, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(t.id, t.state, JSON.stringify(t.tags), t.created_by, t.created_at, t.updated_at).run();
  return t;
}

// 連携からの知らせは会話の中身ではないので、題・最後の発言・書き手・呼びかけには数えない。alias は posts の別名である。
const spoken = (alias: string) => `(SELECT kind FROM participants WHERE id = ${alias}.author) != 'system'`;

// 題の代わりに一覧や検索で見せる、スレッドの最初の投稿の冒頭。
const FIRST_BODY = `(SELECT substr(f.body, 1, 300) FROM posts f WHERE f.thread_id = t.id AND ${spoken("f")} ORDER BY f.seq LIMIT 1)`;

export async function listThreads(db: D1Database, state: "open" | "closed" | "all"): Promise<ThreadSummary[]> {
  const where = state === "all" ? "" : "WHERE t.state = ?1";
  const stmt = db.prepare(
    `SELECT t.*, ${FIRST_BODY} AS first_body, p.seq AS last_seq, p.author AS last_author, substr(p.body, 1, 1000) AS last_body,
       (SELECT count(*) FROM posts WHERE thread_id = t.id) AS post_count,
       (SELECT json_group_array(DISTINCT a.author) FROM posts a WHERE a.thread_id = t.id AND ${spoken("a")}) AS authors
     FROM threads t LEFT JOIN posts p ON p.seq = (SELECT max(l.seq) FROM posts l WHERE l.thread_id = t.id AND ${spoken("l")})
     ${where} ORDER BY t.updated_at DESC LIMIT 200`,
  );
  const r = await (state === "all" ? stmt : stmt.bind(state)).all<Stored<ThreadSummary, "tags" | "authors">>();
  return r.results.map((row) => ({ ...row, tags: parseList(row.tags), authors: parseList(row.authors) }));
}

export async function getThread(db: D1Database, id: string): Promise<Thread | null> {
  const row = await db.prepare("SELECT * FROM threads WHERE id = ?").bind(id).first<Stored<Thread, "tags">>();
  return row && { ...row, tags: parseList(row.tags) };
}

/** タグを渡したものに置き換える。一覧は更新の新しい順で、タグを直しただけでは話が進んでいないので、updated_at は動かさない。 */
export async function setThreadTags(db: D1Database, id: string, tags: readonly string[]): Promise<string[]> {
  const next = normalizeTags(tags);
  await db.prepare("UPDATE threads SET tags = ? WHERE id = ?").bind(JSON.stringify(next), id).run();
  return next;
}

/** 状態が変わったときだけ書き換え、変わったかを返す。連携へ知らせるのは、開いていたスレッドが閉じたときだけである。 */
export async function setThreadState(db: D1Database, id: string, state: "open" | "closed"): Promise<boolean> {
  const r = await db.prepare("UPDATE threads SET state = ?1, updated_at = ?2 WHERE id = ?3 AND state != ?1").bind(state, Date.now(), id).run();
  return r.meta.changes > 0;
}

export async function addPost(db: D1Database, threadId: string, author: string, body: string): Promise<Post> {
  const now = Date.now();
  const [ins] = await db.batch([
    db.prepare("INSERT INTO posts (thread_id, author, body, created_at) VALUES (?, ?, ?, ?) RETURNING seq").bind(threadId, author, body, now),
    db.prepare("UPDATE threads SET updated_at = ? WHERE id = ?").bind(now, threadId),
  ]);
  const seq = (ins.results[0] as { seq: number }).seq;
  return { seq, thread_id: threadId, author, body, created_at: now };
}

/** 1件の投稿。書き手の名前と種類を添える。 */
export async function getPost(db: D1Database, seq: number): Promise<Post | null> {
  return db.prepare(`SELECT p.*, ${AUTHOR_NAME} FROM posts p WHERE p.seq = ?`).bind(seq).first<Post>();
}

export type EditRefusal = "missing" | "forbidden" | "read" | "closed";

/**
 * 所有者が自分の投稿の本文を書き換える。誰かが読んだ投稿と、閉じたスレッドの投稿は直さない。
 * 読んだ記録の確認と書き換えを1つのSQLで行うので、直すのと読まれるのが同時に起きても、読まれた投稿は直らない。
 * 呼びかける相手が変わらないことは、呼ぶ側が shared/mentions.ts で確かめてから呼ぶ。
 */
export async function editPost(db: D1Database, threadId: string, seq: number, by: string, body: string): Promise<{ post: Post } | { refused: EditRefusal }> {
  const r = await db
    .prepare(
      `UPDATE posts SET body = ?1 WHERE seq = ?2 AND thread_id = ?3 AND author = ?4
       AND (SELECT kind FROM participants WHERE id = ?4) = 'owner'
       AND NOT EXISTS (SELECT 1 FROM post_reads WHERE seq = ?2)
       AND (SELECT state FROM threads WHERE id = ?3) = 'open'`,
    )
    .bind(body, seq, threadId, by)
    .run();
  const post = await getPost(db, seq);
  if (r.meta.changes > 0 && post) return { post };
  if (!post || post.thread_id !== threadId) return { refused: "missing" };
  if (post.author !== by || post.author_kind !== "owner") return { refused: "forbidden" };
  return { refused: (await isRead(db, seq)) ? "read" : "closed" };
}

/** 誰かが読んだ投稿か。 */
export async function isRead(db: D1Database, seq: number): Promise<boolean> {
  return (await db.prepare("SELECT 1 AS n FROM post_reads WHERE seq = ?").bind(seq).first()) !== null;
}

/** 連携からの知らせを投稿する。話は進んでいないので、一覧の並びを決める updated_at は動かさない。 */
export async function addNotice(db: D1Database, threadId: string, author: string, text: string): Promise<Post> {
  const now = Date.now();
  const r = await db.prepare("INSERT INTO posts (thread_id, author, body, created_at) VALUES (?, ?, ?, ?) RETURNING seq").bind(threadId, author, text, now).first<{ seq: number }>();
  return { seq: r!.seq, thread_id: threadId, author, author_kind: "system", body: text, created_at: now };
}

/** 参加者の発言のうちスレッドで最初のものか。画面はスレッドを空で作ってから最初の投稿を入れるので、スレッドができたことはこれで決める。 */
export async function isFirstSpoken(db: D1Database, threadId: string, seq: number): Promise<boolean> {
  const r = await db.prepare(`SELECT min(p.seq) AS seq FROM posts p WHERE p.thread_id = ? AND ${spoken("p")}`).bind(threadId).first<{ seq: number | null }>();
  return r?.seq === seq;
}

export async function readPosts(db: D1Database, threadId: string, after: number, limit = 200): Promise<Post[]> {
  const r = await db.prepare(`SELECT p.*, ${AUTHOR_NAME} FROM posts p WHERE p.thread_id = ? AND p.seq > ? ORDER BY p.seq LIMIT ?`).bind(threadId, after, limit).all<Post>();
  return r.results;
}

export type Read = { seq: number; participant: string; read_at: number };

/**
 * 渡した投稿を participant が読んだと記録する。自分の投稿は除き、前に読んだ投稿は最初に読んだ時刻を残す。
 * 新しく記録した投稿があれば true を返す。
 */
export async function markRead(db: D1Database, participant: string, posts: readonly Post[]): Promise<boolean> {
  const seqs = posts.filter((p) => p.author !== participant).map((p) => p.seq);
  if (seqs.length === 0) return false;
  const r = await db
    .prepare("INSERT OR IGNORE INTO post_reads (seq, participant, read_at) SELECT value, ?, ? FROM json_each(?)")
    .bind(participant, Date.now(), JSON.stringify(seqs))
    .run();
  return r.meta.changes > 0;
}

/** スレッドの投稿を読んだ記録。読んだ順に並べる。 */
export async function readsOf(db: D1Database, threadId: string): Promise<Read[]> {
  const r = await db
    .prepare("SELECT r.seq, r.participant, r.read_at FROM post_reads r JOIN posts p ON p.seq = r.seq WHERE p.thread_id = ? ORDER BY r.read_at, r.participant")
    .bind(threadId)
    .all<Read>();
  return r.results;
}

/** 描画準備を試す権利を取る。すでに試した投稿なら false を返し、同じ投稿を二度準備しない。 */
export async function claimPreparation(db: D1Database, seq: number): Promise<boolean> {
  const r = await db.prepare("INSERT OR IGNORE INTO prepared_posts (seq, prepared, attempted_at) VALUES (?, NULL, ?)").bind(seq, Date.now()).run();
  return r.meta.changes > 0;
}

export async function savePrepared(db: D1Database, seq: number, prepared: string): Promise<void> {
  await db.prepare("UPDATE prepared_posts SET prepared = ? WHERE seq = ?").bind(prepared, seq).run();
}

/** 投稿ごとの描画準備。試していない投稿は含まず、試して失敗した投稿は null になる。 */
export async function readPrepared(db: D1Database, seqs: number[]): Promise<Map<number, string | null>> {
  if (seqs.length === 0) return new Map();
  const r = await db
    .prepare(`SELECT seq, prepared FROM prepared_posts WHERE seq IN (SELECT value FROM json_each(?))`)
    .bind(JSON.stringify(seqs))
    .all<{ seq: number; prepared: string | null }>();
  return new Map(r.results.map((row) => [row.seq, row.prepared]));
}

export async function latestSeq(db: D1Database): Promise<number> {
  const r = await db.prepare("SELECT coalesce(max(seq), 0) AS seq FROM posts").first<{ seq: number }>();
  return r?.seq ?? 0;
}

// エージェントが投稿を読むとき、書き手のIDだけでは誰か分からないので、今の名前を添える。
// 書き手の種類も添え、連携からの知らせ（system）を参加者の発言と見分けられるようにする。
const AUTHOR_NAME = "(SELECT name FROM participants WHERE id = p.author) AS author_name, (SELECT kind FROM participants WHERE id = p.author) AS author_kind";

/** 呼びかけられる名前。連携からの知らせの書き手は待たないので含めない。 */
export async function callableNames(db: D1Database): Promise<string[]> {
  return (await listParticipants(db)).filter((p) => p.kind !== "system").map((p) => p.name);
}

// 参加者を呼んだ新しい投稿の場所。本文は渡さず、呼ばれた側が read_thread で読みに行く。自分への呼びかけは数えない。
// SQLでは名前を含む投稿までを絞り、呼びかけかどうかは画面と同じ判定（shared/mentions.ts）で決める。
export type Mention = { seq: number; thread_id: string };
export async function mentionsFor(db: D1Database, me: string, after: number, threadId?: string): Promise<Mention[]> {
  const stmt = db.prepare(
    `SELECT p.seq, p.thread_id, p.body, m.name FROM posts p JOIN participants m ON m.id = ?2
     WHERE p.seq > ?1 AND p.author != ?2 AND ${spoken("p")} AND p.body LIKE '%@' || m.name || '%' ${threadId ? "AND p.thread_id = ?3" : ""}
     ORDER BY p.seq LIMIT 200`,
  );
  const rows = (await (threadId ? stmt.bind(after, me, threadId) : stmt.bind(after, me)).all<Mention & { body: string; name: string }>()).results;
  if (rows.length === 0) return [];
  const names = await callableNames(db);
  return rows
    .filter((r) => mentionedNames(r.body, names).includes(r.name))
    .slice(0, 50)
    .map(({ seq, thread_id }) => ({ seq, thread_id }));
}

/** 投稿が呼んでいる参加者の今の名前。書き手自身は含めない。 */
export async function calledNames(db: D1Database, seq: number): Promise<string[]> {
  const post = await db.prepare(`SELECT p.body, ${AUTHOR_NAME} FROM posts p WHERE p.seq = ?`).bind(seq).first<{ body: string; author_name: string | null }>();
  if (!post) return [];
  return mentionedNames(post.body, await callableNames(db)).filter((name) => name !== post.author_name);
}

/** 名前を持つ参加者。呼びかけと同じく英字の大小を区別せずに比べる。 */
export async function participantNamed(db: D1Database, name: string): Promise<Participant | null> {
  const key = name.toLowerCase();
  return (await listParticipants(db)).find((p) => p.name.toLowerCase() === key) ?? null;
}

// 3文字以上は trigram の索引で、2文字以下は索引を使わずに探す。
export async function search(db: D1Database, q: string): Promise<(Post & { first_body: string | null })[]> {
  const term = q.trim();
  if (!term) return [];
  const sql =
    [...term].length >= 3
      ? `SELECT p.*, ${FIRST_BODY} AS first_body FROM posts_fts f JOIN posts p ON p.seq = f.rowid JOIN threads t ON t.id = p.thread_id
         WHERE posts_fts MATCH ?1 ORDER BY p.seq DESC LIMIT 50`
      : `SELECT p.*, ${FIRST_BODY} AS first_body FROM posts p JOIN threads t ON t.id = p.thread_id WHERE p.body LIKE '%' || ?1 || '%' ORDER BY p.seq DESC LIMIT 50`;
  const arg = [...term].length >= 3 ? `"${term.replaceAll('"', '""')}"` : term;
  return (await db.prepare(sql).bind(arg).all<Post & { first_body: string | null }>()).results;
}

/**
 * 本文に語を含むスレッドと、その中で一番新しく当たった投稿。画面の一覧はスレッドを単位に並べるので、投稿の当たりをスレッドごとにまとめる。
 * 3文字以上は trigram の索引で、2文字以下は索引を使わずに探す。
 */
export async function searchThreads(db: D1Database, q: string): Promise<Post[]> {
  const term = q.trim();
  if (!term) return [];
  const trigram = [...term].length >= 3;
  const matched = trigram
    ? "SELECT p.thread_id, max(p.seq) AS seq FROM posts_fts f JOIN posts p ON p.seq = f.rowid WHERE posts_fts MATCH ?1 GROUP BY p.thread_id"
    : "SELECT thread_id, max(seq) AS seq FROM posts WHERE body LIKE '%' || ?1 || '%' GROUP BY thread_id";
  const arg = trigram ? `"${term.replaceAll('"', '""')}"` : term;
  return (await db.prepare(`SELECT p.* FROM (${matched}) m JOIN posts p ON p.seq = m.seq ORDER BY p.seq DESC LIMIT 200`).bind(arg).all<Post>()).results;
}

export async function createAttachment(db: D1Database, threadId: string, uploader: string, name: string, mime: string): Promise<Attachment & { upload_token: string }> {
  const a = { id: newId("at"), thread_id: threadId, uploader, name, mime, size: null, created_at: Date.now(), upload_token: crypto.randomUUID() };
  await db.prepare("INSERT INTO attachments (id, thread_id, uploader, name, mime, size, upload_token, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?)")
    .bind(a.id, a.thread_id, a.uploader, a.name, a.mime, a.upload_token, a.created_at).run();
  return a;
}

export async function getAttachment(db: D1Database, id: string): Promise<(Attachment & { upload_token: string | null }) | null> {
  return db.prepare("SELECT * FROM attachments WHERE id = ?").bind(id).first();
}

export async function finishUpload(db: D1Database, id: string, size: number): Promise<void> {
  await db.prepare("UPDATE attachments SET size = ?, upload_token = NULL WHERE id = ?").bind(size, id).run();
}

export type TaskRow = { id: string; participant: string; after_seq: number; thread_id: string | null; status: string; result: string | null; created_at: number; updated_at: number };

export async function createTask(db: D1Database, participant: string, after: number, threadId: string | null): Promise<TaskRow> {
  const now = Date.now();
  const t: TaskRow = { id: newId("task"), participant, after_seq: after, thread_id: threadId, status: "working", result: null, created_at: now, updated_at: now };
  await db.prepare("INSERT INTO tasks (id, participant, after_seq, thread_id, status, result, created_at, updated_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?)")
    .bind(t.id, t.participant, t.after_seq, t.thread_id, t.status, t.created_at, t.updated_at).run();
  return t;
}

export async function getTask(db: D1Database, id: string): Promise<TaskRow | null> {
  return db.prepare("SELECT * FROM tasks WHERE id = ?").bind(id).first<TaskRow>();
}

export async function settleTask(db: D1Database, id: string, status: string, result: unknown): Promise<void> {
  await db.prepare("UPDATE tasks SET status = ?, result = ?, updated_at = ? WHERE id = ? AND status = 'working'")
    .bind(status, result === undefined ? null : JSON.stringify(result), Date.now(), id).run();
}

export async function listParticipants(db: D1Database): Promise<Participant[]> {
  return (await db.prepare("SELECT id, kind, name, icon FROM participants ORDER BY created_at").all<Participant>()).results;
}

export async function getParticipant(db: D1Database, id: string): Promise<Participant | null> {
  return db.prepare("SELECT id, kind, name, icon FROM participants WHERE id = ?").bind(id).first<Participant>();
}

export async function renameParticipant(db: D1Database, id: string, name: string): Promise<void> {
  await db.prepare("UPDATE participants SET name = ? WHERE id = ?").bind(name, id).run();
}

// iconはR2の置き場ではなく版の印で、画像を替えるたびに変えて、画面の読み込み直しを促す。
export async function setParticipantIcon(db: D1Database, id: string, version: string): Promise<void> {
  await db.prepare("UPDATE participants SET icon = ? WHERE id = ?").bind(version, id).run();
}
