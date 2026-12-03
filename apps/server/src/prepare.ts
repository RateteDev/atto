// 準備は投稿を受けたときに1回だけ行い、SQLiteに残す。開くたびに準備し直さず、URLカードの取得もブラウザからはできないため。
import type { Database } from "bun:sqlite";
import { type Segment, spanText } from "@yomilo/core";
import type { MediaDelivery } from "@yomilo/directives/media";
import type { PageFetch } from "@yomilo/directives/url-card";
import { interpretPageTitle } from "@yomilo/directives/url-card/fetch";
import { scanMentions } from "@itoguchi/shared/mentions";
import { markdownToHtml } from "@itoguchi/article/markdown";
import { type PreparedBody, prepareSegments } from "@itoguchi/article/prepare";
import { createHtmlRenderer } from "@yomilo/html";
import { renderers } from "@itoguchi/article/render";
import { PREPARATION_VERSION } from "./preparation-version";
import { type ArticleHost, createArticleYomilo } from "@itoguchi/article/yomilo";
import * as db from "./db";
import { log } from "./log";

/** 所有者の投稿は吹き出しで、Markdownとして描かないので準備しない。所有者の参加者のidは固定である。 */
const OWNER = "owner";
type PrepareEnv = { DB: Database };
const URL_CARD_TIMEOUT_MS = 5000;
/** スレッドを開いたときに、まだ準備していない古い投稿をいくつまで準備するか。1回の応答の計算を抑えるため、残りは次に開いたときに回す。 */
export const BACKFILL_PER_REQUEST = 3;
const yomilo = createArticleYomilo();
const draw = createHtmlRenderer(yomilo, renderers);

function attachmentDelivery(env: PrepareEnv, src: string): MediaDelivery | null {
  const id = /^attachments\/([\w]+)/.exec(src)?.[1];
  const a = id ? db.getAttachment(env.DB, id) : null;
  return a && a.size !== null ? { kind: "reference", value: { reference: `/api/attachments/${a.id}` } } : null;
}

const UNFETCHED_PAGE: PageFetch = { title: { state: "missing" }, icon: { state: "not-requested" } };

async function fetchPage(href: string): Promise<PageFetch> {
  try {
    const res = await fetch(href, { signal: AbortSignal.timeout(URL_CARD_TIMEOUT_MS), headers: { "User-Agent": "Itoguchi URL card" } });
    if (!res.ok) return { title: { state: "failed", value: { message: `HTTP ${res.status}` } }, icon: { state: "not-requested" } };
    const title = interpretPageTitle(await res.text());
    return { title: title ? { state: "available", value: title } : { state: "missing" }, icon: { state: "not-requested" } };
  } catch (error) {
    return { title: { state: "failed", value: { message: String(error) } }, icon: { state: "not-requested" } };
  }
}

function host(env: PrepareEnv, missing: (src: string) => MediaDelivery, page: (href: string) => Promise<PageFetch>): ArticleHost {
  const media = (src: string) => attachmentDelivery(env, src) ?? missing(src);
  return {
    image: media,
    video: media,
    page,
    tweet: () => ({ state: "unavailable", value: { reason: { kind: "missing" } } }),
  };
}

function savingHost(env: PrepareEnv): ArticleHost {
  return host(
    env,
    (src) => {
      throw new Error(`${src} is not an uploaded attachment of this board`);
    },
    fetchPage,
  );
}

async function prepareBody(env: PrepareEnv, body: string): Promise<PreparedBody> {
  const { segments } = yomilo.check(body, { fix: "unsafe" });
  return prepareSegments(yomilo, segments, savingHost(env), markdownToHtml, PREPARATION_VERSION);
}

type Span = { start: { line: number }; end: { line: number } };
type Problem = { lines: Span; message: string };

function lineOf(body: string, text: string): Span {
  const at = body.indexOf(text);
  const line = at < 0 ? 1 : body.slice(0, at).split("\n").length;
  return { start: { line }, end: { line } };
}

function syntaxProblems(body: string): { source: string; segments: Segment[]; problems: Problem[] } {
  const fixed = yomilo.check(body, { fix: "unsafe" });
  if (fixed.problems.length === 0) return { source: fixed.source, segments: fixed.segments, problems: [] };
  const whole: Span = { start: { line: 1 }, end: { line: body.split("\n").length } };
  const left = yomilo.check(body).problems.filter((p) => p.fix === null);
  const reported = left.length > 0 ? left : fixed.problems;
  return { source: fixed.source, segments: fixed.segments, problems: reported.map((p) => ({ lines: p.span ?? whole, message: p.message })) };
}

/**
 * エージェントの本文を、保存する前に画面と同じ部品で準備し、描けるかを確かめる。
 * 要素ごとの記法の判定に加え、素材が添付として届くか、描画部が受け付けるかまで見る。後の2つは失敗すると投稿全体が通常のMarkdownに落ちるため。
 */
async function checkBody(env: PrepareEnv, body: string): Promise<{ prepared: PreparedBody } | { problems: Problem[] }> {
  const checked = syntaxProblems(body);
  const problems: Problem[] = [...mentionProblems(env, body), ...checked.problems];
  for (const item of checked.segments) {
    if (item.content.kind === "rejected") continue;
    const absent: string[] = [];
    const trial = host(
      env,
      (src) => {
        absent.push(src);
        return { kind: "reference", value: { reference: src } };
      },
      async () => UNFETCHED_PAGE,
    );
    try {
      const ready = await yomilo.prepare([item], trial);
      if (absent.length === 0) draw(ready);
    } catch (error) {
      problems.push({ lines: lineOf(body, spanText(checked.source, item.span).split("\n")[0] ?? ""), message: error instanceof Error ? error.message : String(error) });
    }
    for (const src of absent) problems.push({ lines: lineOf(body, src), message: `${src} is not an uploaded attachment of this board` });
  }
  if (problems.length > 0) return { problems: problems.sort((a, b) => a.lines.start.line - b.lines.start.line) };
  return { prepared: await prepareBody(env, body) };
}

function mentionProblems(env: PrepareEnv, body: string): Problem[] {
  return scanMentions(body, db.callables(env.DB)).undelimited.map(({ start, end, next }) => {
    const line = body.slice(0, start).split("\n").length;
    const written = body.slice(start, end);
    return {
      lines: { start: { line }, end: { line } },
      message: `${written} is followed by ${JSON.stringify(next)}, so it mentions nobody. Put a half-width space or a newline right after it, or wrap the text in backticks if it is not a mention`,
    };
  });
}

/** 本文に描けない部分があり、保存しなかったことを表す。メッセージは、書き手がそのまま直しに行ける形の誤りの行である。 */
export class BodyRejected extends Error {
  constructor(readonly problems: Problem[]) {
    const where = (p: Problem) => (p.lines.start.line === p.lines.end.line ? `line ${p.lines.start.line}` : `lines ${p.lines.start.line}-${p.lines.end.line}`);
    super(
      [
        `Not posted: ${problems.length === 1 ? "1 part" : `${problems.length} parts`} of the body cannot be drawn. Fix these lines and post again.`,
        ...problems.map((p) => `- ${where(p)}: ${p.message}`),
      ].join("\n"),
    );
  }
}

/**
 * 保存する本文を確かめ、保存に添える描画準備を返す。描けない本文は BodyRejected を投げる。
 * 所有者の本文は吹き出しで描くので、確かめず準備もしない。
 */
export async function prepareForSave(env: PrepareEnv, author: string, body: string): Promise<PreparedBody | undefined> {
  if (author === OWNER) return undefined;
  const r = await checkBody(env, body);
  if ("problems" in r) throw new BodyRejected(r.problems);
  return r.prepared;
}

/** 確かめ済みの準備を、保存した投稿に結び付けて残す。 */
export function savePrepared(env: PrepareEnv, post: { thread_id: string; seq: number }, prepared: PreparedBody): void {
  db.claimPreparation(env.DB, post.thread_id, post.seq);
  db.savePrepared(env.DB, post.thread_id, post.seq, JSON.stringify(prepared));
}

/**
 * 投稿を準備してSQLiteに残す。先に「試した」印を置いてから準備するので、計算の上限で止まっても、その投稿は通常のMarkdownで描かれ、
 * 開くたびに準備をやり直して止まり続けることはない。失敗は投稿を妨げず、記録だけ残す。
 */
export async function preparePost(env: PrepareEnv, post: { thread_id: string; seq: number; author: string; body: string }): Promise<void> {
  if (post.author === OWNER) return;
  if (!db.claimPreparation(env.DB, post.thread_id, post.seq)) return;
  try {
    const prepared = await prepareBody(env, post.body);
    db.savePrepared(env.DB, post.thread_id, post.seq, JSON.stringify(prepared));
  } catch (error) {
    log.error({ thread: post.thread_id, seq: post.seq, err: error }, "prepare failed");
  }
}

export async function prepareUnprepared(env: PrepareEnv): Promise<void> {
  const stale = db.forgetPreparedExcept(env.DB, PREPARATION_VERSION);
  if (stale > 0) log.info({ posts: stale, version: PREPARATION_VERSION }, "forgot preparations of another version");
  const posts = db.unpreparedPosts(env.DB, OWNER);
  if (posts.length === 0) return;
  log.info({ posts: posts.length }, "preparing posts");
  for (const post of posts) await preparePost(env, post);
  log.info({ posts: posts.length }, "prepared posts");
}

/** 画面へ返す投稿に、描画準備を添える。準備していない古い投稿は、少しずつここで準備する。 */
export async function withPrepared<T extends { thread_id: string; seq: number; author: string; body: string }>(env: PrepareEnv, posts: T[]): Promise<(T & { prepared: unknown })[]> {
  const read = () => (posts[0] ? db.readPrepared(env.DB, posts[0].thread_id, posts.map((p) => p.seq)) : new Map<number, string | null>());
  let found = read();
  const missing = posts.filter((p) => p.author !== OWNER && !found.has(p.seq)).slice(0, BACKFILL_PER_REQUEST);
  if (missing.length > 0) {
    for (const p of missing) await preparePost(env, p);
    found = read();
  }
  return posts.map((p) => {
    const prepared = found.get(p.seq);
    return { ...p, prepared: prepared ? JSON.parse(prepared) : null };
  });
}
