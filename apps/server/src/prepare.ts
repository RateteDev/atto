// エージェントの投稿を、画面が描く描画用文書へ準備する。判断はyomiloのWASMに委ね、準備の流れは packages/article の部品を使う。
// 準備は投稿を受けたときに1回だけ行い、SQLiteに残す。開くたびに準備し直さず、URLカードの取得もブラウザからはできないため。
import type { Database } from "bun:sqlite";
import * as engine from "@yomilo/wasm";
import { scanMentions } from "@itoguchi/shared/mentions";
import { markdownToHtml } from "@itoguchi/article/markdown";
import { type PreparedBody, type PrepareHost, prepareBody } from "@itoguchi/article/prepare";
import { normalizeStrictMarkdown } from "@itoguchi/article/strict-compat";
import { createArticleYomilo, renderArticle } from "@itoguchi/article/yomilo";
import * as db from "./db";
import { log } from "./log";

/** 所有者の投稿は吹き出しで、Markdownとして描かないので準備しない。所有者の参加者のidは固定である。 */
const OWNER = "owner";
type PrepareEnv = { DB: Database };
const URL_CARD_TIMEOUT_MS = 5000;
/** スレッドを開いたときに、まだ準備していない古い投稿をいくつまで準備するか。1回の応答の計算を抑えるため、残りは次に開いたときに回す。 */
export const BACKFILL_PER_REQUEST = 3;
const yomilo = createArticleYomilo(engine);

function host(env: PrepareEnv): PrepareHost {
  return {
    // 添付の画像と動画は、画面がログイン状態のまま読むURLで渡す。中身を埋め込むと、SQLiteの行が添付の大きさだけ膨らむため。
    async media(name) {
      const id = /^attachments\/([\w]+)/.exec(name)?.[1];
      const a = id ? db.getAttachment(env.DB, id) : null;
      return a && a.size !== null ? { kind: "reference", value: { reference: `/api/attachments/${a.id}` } } : undefined;
    },
    async page(href) {
      try {
        const res = await fetch(href, { signal: AbortSignal.timeout(URL_CARD_TIMEOUT_MS), headers: { "User-Agent": "Itoguchi URL card" } });
        if (!res.ok) return { title: { state: "failed", value: { message: `HTTP ${res.status}` } }, icon: { state: "not-requested" } };
        const title = engine.interpretPageTitle(await res.text());
        return { title: title ? { state: "available", value: title } : { state: "missing" }, icon: { state: "not-requested" } };
      } catch (error) {
        return { title: { state: "failed", value: { message: String(error) } }, icon: { state: "not-requested" } };
      }
    },
    markdownToHtml,
  };
}

type Span = { start: { line: number }; end: { line: number } };
/** 本文のうち、画面で描けない部分。行は本文の行で、下ごしらえ（strict-compat）は行の数を変えない。 */
type Problem = { lines: Span; message: string };

/**
 * エージェントの本文を、保存する前に画面と同じ部品で準備し、描けるかを確かめる。
 * 要素ごとの記法の判定に加え、素材が添付として届くか、描画部が受け付けるかまで見る。後の2つは失敗すると投稿全体が通常のMarkdownに落ちるため。
 */
async function checkBody(env: PrepareEnv, body: string): Promise<{ prepared: PreparedBody } | { problems: Problem[] }> {
  const source = normalizeStrictMarkdown(body).text;
  const checked = yomilo.check(source);
  const whole: Span = { start: { line: 1 }, end: { line: source.split("\n").length } };
  const problems: Problem[] = [...mentionProblems(env, body), ...checked.problems.map((p) => ({ lines: p.span ?? whole, message: p.message }))];
  // 誤りを1回で全部返すため、要素ごとに描けるところまで確かめる。URLカードは取りに行かず、取れなかった形で描けるかだけを見る。
  for (const item of checked.segments) {
    if (item.content.kind === "rejected") continue;
    const need = engine.requiredInputs(item);
    const inputs = engine.defaultPreparationInputs();
    let missing = false;
    for (const [kind, names, slot] of [["image", need.images, inputs.images], ["video", need.videos, inputs.videos]] as const) {
      for (const name of names) {
        const delivery = await host(env).media(name, kind);
        if (delivery) slot[name] = delivery;
        else {
          problems.push({ lines: item.span, message: `${name} is not an uploaded attachment of this board` });
          missing = true;
        }
      }
    }
    if (missing) continue;
    for (const href of need.pages) inputs.pages[href] = { title: { state: "missing" }, icon: { state: "not-requested" } };
    try {
      renderArticle([engine.prepareSegment(item, inputs)]);
    } catch (error) {
      const diagnostics = error instanceof engine.YomiloError ? error.details.diagnostics : [];
      if (diagnostics.length > 0) problems.push(...diagnostics.map((d) => ({ lines: d.span ?? item.span, message: d.message })));
      else problems.push({ lines: item.span, message: error instanceof Error ? error.message : String(error) });
    }
  }
  if (problems.length > 0) return { problems: problems.sort((a, b) => a.lines.start.line - b.lines.start.line) };
  return { prepared: await prepareBody(yomilo, body, host(env)) };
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
    const prepared = await prepareBody(yomilo, post.body, host(env));
    db.savePrepared(env.DB, post.thread_id, post.seq, JSON.stringify(prepared));
  } catch (error) {
    log.error({ thread: post.thread_id, seq: post.seq, err: error }, "prepare failed");
  }
}

/** まだ準備していないエージェントの投稿を、新しい順にすべて準備する。描画準備の形が変わる版上げのあとに、サーバーの起動から裏で流す。 */
export async function prepareUnprepared(env: PrepareEnv): Promise<void> {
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
