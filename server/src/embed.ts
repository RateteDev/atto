// ローカルの OpenAI 互換埋め込み口（ATTO_EMBED_URL）を使ったハイブリッド検索（FTS5 + ベクトル RRF）。
// 推論プロセスは外へ逃がし、ベクトル保存（SQLite post_embeddings）・内積計算・RRF 合算は atto 内に自前で持つ。
import type { Database } from "bun:sqlite";
import { PAGE_SIZE } from "@atto/shared/paging";
import * as db from "./db";
import { log } from "./log";

export type EmbedConfig = {
  url: string;
  model: string;
};

type EmbedEnv = {
  DB: Database;
  EMBED: EmbedConfig | undefined;
  EMBED_INDEX: EmbeddingIndex;
};

/** 無関係なノイズを拾わないためのコサイン類似度の下限。 */
const MIN_SIMILARITY = 0.25;
/** RRF (Reciprocal Rank Fusion) の平滑化定数。 */
const RRF_K = 60;
/** 埋め込みへ渡す本文の上限文字数（長大な貼り付けで推論が遅くならないようにする）。 */
const MAX_EMBED_CHARS = 4000;

export function readEmbedConfig(): EmbedConfig | undefined {
  const raw = process.env.ATTO_EMBED_URL?.trim();
  if (!raw) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`ATTO_EMBED_URL must be a valid URL, got ${raw}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`ATTO_EMBED_URL must use http or https, got ${raw}`);
  }
  return {
    url: parsed.toString(),
    model: process.env.ATTO_EMBED_MODEL?.trim() || "embeddinggemma",
  };
}

function normalizeVec(raw: readonly number[]): Float32Array {
  const vec = new Float32Array(raw.length);
  let norm = 0;
  for (let i = 0; i < raw.length; i++) {
    const v = raw[i]!;
    vec[i] = v;
    norm += v * v;
  }
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < vec.length; i++) vec[i] = vec[i]! / norm;
  return vec;
}

function toBytes(vec: Float32Array): Uint8Array {
  return new Uint8Array(vec.buffer, vec.byteOffset, vec.byteLength);
}

function fromBytes(bytes: Uint8Array, dim: number): Float32Array {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Float32Array(copy.buffer, 0, dim);
}

function dot(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i]! * b[i]!;
  return sum;
}

function cleanForEmbed(body: string): string {
  const cleaned = body
    .replace(/^::[a-z-]+(?:\{[^}]*\})?$/gm, " ")
    .replace(/\s+/g, " ")
    .trim();
  return [...cleaned].slice(0, MAX_EMBED_CHARS).join("");
}

type IndexEntry = { postId: number; threadId: string; seq: number; author: string; vec: Float32Array };

/** SQLite と同期するインメモリの正規化ベクトル一覧。10万件規模まで数十ms以内で総当たりできる。 */
export class EmbeddingIndex {
  private entries = new Map<number, IndexEntry>();
  model: string | null = null;
  dim = 0;

  load(database: Database, model: string, dim: number): void {
    this.model = model;
    this.dim = dim;
    this.entries.clear();
    for (const row of db.loadEmbeddings(database, model, dim)) {
      if (row.vec.byteLength !== dim * 4) continue;
      this.entries.set(row.post_id, {
        postId: row.post_id,
        threadId: row.thread_id,
        seq: row.seq,
        author: row.author,
        vec: fromBytes(row.vec, dim),
      });
    }
  }

  upsert(entry: IndexEntry): void {
    if (this.dim && entry.vec.length !== this.dim) return;
    this.entries.set(entry.postId, entry);
  }

  deleteThread(threadId: string): void {
    for (const [id, entry] of this.entries) {
      if (entry.threadId === threadId) this.entries.delete(id);
    }
  }

  search(queryVec: Float32Array, options: { threadId?: string; authorId?: string; limit: number }): { postId: number; threadId: string; seq: number; score: number }[] {
    if (this.dim === 0 || queryVec.length !== this.dim) return [];
    const hits: { postId: number; threadId: string; seq: number; score: number }[] = [];
    for (const entry of this.entries.values()) {
      if (options.threadId && entry.threadId !== options.threadId) continue;
      if (options.authorId && entry.author !== options.authorId) continue;
      const score = dot(entry.vec, queryVec);
      if (score >= MIN_SIMILARITY) hits.push({ postId: entry.postId, threadId: entry.threadId, seq: entry.seq, score });
    }
    hits.sort((a, b) => b.score - a.score);
    return hits.slice(0, options.limit);
  }

  get size(): number {
    return this.entries.size;
  }
}

async function fetchEmbedding(config: EmbedConfig, text: string, timeoutMs = 15_000): Promise<{ model: string; vec: Float32Array }> {
  const res = await fetch(config.url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: config.model, input: text }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`embedding server returned HTTP ${res.status}`);
  const data = (await res.json()) as { model?: unknown; data?: { embedding?: unknown }[] };
  const raw = data.data?.[0]?.embedding;
  if (!Array.isArray(raw) || raw.length === 0 || typeof raw[0] !== "number") {
    throw new Error("embedding server returned invalid embedding vector");
  }
  const model = typeof data.model === "string" && data.model.trim() ? data.model.trim() : config.model;
  return { model, vec: normalizeVec(raw as number[]) };
}

/** 1件の投稿を埋め込んで SQLite とメモリ索引へ反映する。失敗は投稿を妨げず記録だけ残す。 */
export async function embedPost(env: EmbedEnv, threadId: string, seq: number): Promise<void> {
  if (!env.EMBED) return;
  const post = db.getPostWithId(env.DB, threadId, seq);
  if (!post) return;
  const text = cleanForEmbed(post.body);
  if (!text) return;
  try {
    const { model, vec } = await fetchEmbedding(env.EMBED, text);
    if (env.EMBED_INDEX.model && (env.EMBED_INDEX.model !== model || env.EMBED_INDEX.dim !== vec.length)) {
      const stale = db.forgetEmbeddingsExcept(env.DB, model, vec.length);
      log.info({ stale, model, dim: vec.length }, "embedding model changed; rebuilding index");
      env.EMBED_INDEX.load(env.DB, model, vec.length);
    } else if (!env.EMBED_INDEX.model) {
      env.EMBED_INDEX.load(env.DB, model, vec.length);
    }
    db.saveEmbedding(env.DB, post.id, model, vec.length, toBytes(vec));
    env.EMBED_INDEX.upsert({ postId: post.id, threadId: post.thread_id, seq: post.seq, author: post.author, vec });
  } catch (err) {
    log.warn({ thread: threadId, seq, err }, "embedding post failed");
  }
}

/** 起動時に現在のモデル・次元を確かめ、別モデルの古いベクトルを消してから未計算の投稿を裏で埋める。 */
export async function embedUnembedded(env: EmbedEnv): Promise<void> {
  if (!env.EMBED) return;
  let probe: { model: string; vec: Float32Array };
  try {
    probe = await fetchEmbedding(env.EMBED, "probe", 10_000);
  } catch (err) {
    log.warn({ err }, "embedding server unavailable at startup; vector search will retry on demand");
    return;
  }
  const dim = probe.vec.length;
  const stale = db.forgetEmbeddingsExcept(env.DB, probe.model, dim);
  if (stale > 0) log.info({ posts: stale, model: probe.model, dim }, "forgot embeddings of another model");
  env.EMBED_INDEX.load(env.DB, probe.model, dim);
  const missing = db.unembeddedPosts(env.DB);
  if (missing.length === 0) {
    log.info({ posts: env.EMBED_INDEX.size, model: probe.model, dim }, "embeddings ready");
    return;
  }
  log.info({ missing: missing.length, model: probe.model, dim }, "embedding posts in background");
  for (const post of missing) {
    const text = cleanForEmbed(post.body);
    if (!text) continue;
    try {
      const { model, vec } = await fetchEmbedding(env.EMBED, text);
      if (vec.length !== dim) continue;
      db.saveEmbedding(env.DB, post.id, model, dim, toBytes(vec));
      env.EMBED_INDEX.upsert({ postId: post.id, threadId: post.thread_id, seq: post.seq, author: post.author, vec });
    } catch (err) {
      log.warn({ thread: post.thread_id, seq: post.seq, err }, "background embedding failed");
    }
  }
  log.info({ posts: env.EMBED_INDEX.size, model: probe.model, dim }, "background embedding complete");
}

/** スレッド横断検索。FTS5 の結果とベクトル検索の結果を RRF で合算する。埋め込み無効・失敗時は FTS5 のみを返す。 */
export async function searchThreadsHybrid(env: EmbedEnv, q: string): Promise<db.Post[]> {
  const fts = db.searchThreads(env.DB, q);
  const term = q.trim();
  if (!term || !env.EMBED || env.EMBED_INDEX.size === 0) return fts;

  let vectorHits: { postId: number; threadId: string; seq: number; score: number }[];
  try {
    const { vec } = await fetchEmbedding(env.EMBED, term, 5_000);
    vectorHits = env.EMBED_INDEX.search(vec, { limit: 100 });
  } catch (err) {
    log.warn({ err }, "vector thread search failed; falling back to FTS5");
    return fts;
  }
  if (vectorHits.length === 0) return fts;

  // スレッドごとに最も類似度の高い投稿を1件だけ代表として取る。
  const bestByThread = new Map<string, { postId: number; rank: number }>();
  let vecRank = 0;
  for (const hit of vectorHits) {
    if (!bestByThread.has(hit.threadId)) bestByThread.set(hit.threadId, { postId: hit.postId, rank: ++vecRank });
  }

  const rrf = new Map<string, number>();
  const ftsByThread = new Map<string, db.Post>();
  fts.forEach((post, i) => {
    ftsByThread.set(post.thread_id, post);
    // 語句の直接一致（FTS5）をわずかに優遇しつつ、言い換え一致も上位へ上げる。
    rrf.set(post.thread_id, (rrf.get(post.thread_id) ?? 0) + 1.2 / (RRF_K + i + 1));
  });
  for (const [threadId, { rank }] of bestByThread) {
    rrf.set(threadId, (rrf.get(threadId) ?? 0) + 1.0 / (RRF_K + rank));
  }

  const needIds = [...bestByThread.entries()].filter(([tid]) => !ftsByThread.has(tid)).map(([, v]) => v.postId);
  const loaded = db.getPostsByIds(env.DB, needIds);
  const rankedThreads = [...rrf.entries()].sort((a, b) => b[1] - a[1]).slice(0, 200);
  const out: db.Post[] = [];
  for (const [tid] of rankedThreads) {
    const post = ftsByThread.get(tid) ?? loaded.get(bestByThread.get(tid)!.postId);
    if (post) out.push(post);
  }
  return out;
}

/** スレッド内検索。1ページ目かつ語句指定があるときは FTS5 とベクトル検索を RRF で合算する。 */
export async function searchPostsHybrid(
  env: EmbedEnv,
  q: string,
  threadId: string,
  options: { before?: number; authorId?: string; limit?: number } = {},
): Promise<{ posts: db.Post[]; has_older: boolean }> {
  const fts = db.searchPosts(env.DB, q, threadId, options);
  const term = q.trim();
  if (!term || options.before !== undefined || !env.EMBED || env.EMBED_INDEX.size === 0) return fts;

  const pageSize = options.limit ?? PAGE_SIZE;
  let vectorHits: { postId: number; threadId: string; seq: number; score: number }[];
  try {
    const { vec } = await fetchEmbedding(env.EMBED, term, 5_000);
    vectorHits = env.EMBED_INDEX.search(vec, { threadId, authorId: options.authorId, limit: pageSize });
  } catch (err) {
    log.warn({ err }, "vector post search failed; falling back to FTS5");
    return fts;
  }
  if (vectorHits.length === 0) return fts;

  const rrf = new Map<number, number>();
  const ftsBySeq = new Map<number, db.Post>();
  // FTS は新しい順で評価する（searchPosts は表示用に昇順へ反転して返している）。
  [...fts.posts].reverse().forEach((post, i) => {
    ftsBySeq.set(post.seq, post);
    rrf.set(post.seq, (rrf.get(post.seq) ?? 0) + 1.2 / (RRF_K + i + 1));
  });
  const vecBySeq = new Map<number, number>();
  vectorHits.forEach((hit, i) => {
    vecBySeq.set(hit.seq, hit.postId);
    rrf.set(hit.seq, (rrf.get(hit.seq) ?? 0) + 1.0 / (RRF_K + i + 1));
  });

  const needIds = [...vecBySeq.entries()].filter(([seq]) => !ftsBySeq.has(seq)).map(([, id]) => id);
  const loaded = db.getPostsByIds(env.DB, needIds);
  const topSeqs = [...rrf.entries()].sort((a, b) => b[1] - a[1]).slice(0, pageSize).map(([seq]) => seq);
  const posts = topSeqs
    .map((seq) => ftsBySeq.get(seq) ?? loaded.get(vecBySeq.get(seq)!))
    .filter((p): p is db.Post => p !== undefined)
    .sort((a, b) => a.seq - b.seq);
  return { posts, has_older: fts.has_older };
}
