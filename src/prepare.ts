// エージェントの投稿を、画面が描く描画用文書へ準備する。判断はyomiloのWASMに委ね、準備の流れは画面のデモと同じ部品を使う。
// 準備は投稿を受けたときに1回だけ行い、D1に残す。開くたびに準備し直さず、URLカードの取得もブラウザからはできないため。
import yomiloWasm from "../shared/yomilo/yomilo_wasm_bg.wasm";
import * as raw from "../shared/yomilo/yomilo_wasm.js";
import { markdownToHtml } from "../ui/article/markdown";
import { type PrepareHost, prepareBody, wrapYomilo, type YomiloApi } from "../ui/article/prepare";
import * as db from "./db";

/** 所有者の投稿は吹き出しで、Markdownとして描かないので準備しない。所有者の参加者のidは固定である。 */
const OWNER = "owner";
type PrepareEnv = { DB: D1Database };
const URL_CARD_TIMEOUT_MS = 5000;
/** スレッドを開いたときに、まだ準備していない古い投稿をいくつまで準備するか。1回の応答の計算を抑えるため、残りは次に開いたときに回す。 */
export const BACKFILL_PER_REQUEST = 3;

let api: YomiloApi | null = null;
function yomilo(): YomiloApi {
  // WASMと読み込み口は tools/build-yomilo-web.sh が同じ作りから置く。食い違えば、ここで読み込みに失敗する。
  if (!api) {
    raw.initSync({ module: yomiloWasm });
    api = wrapYomilo(raw);
  }
  return api;
}

function host(env: PrepareEnv): PrepareHost {
  return {
    // 添付の画像と動画は、画面がログイン状態のまま読むURLで渡す。中身を埋め込むと、D1の行が添付の大きさだけ膨らむため。
    async media(name) {
      const id = /^attachments\/([\w]+)/.exec(name)?.[1];
      const a = id ? await db.getAttachment(env.DB, id) : null;
      return a && a.size !== null ? { kind: "reference", value: { reference: `/api/attachments/${a.id}` } } : undefined;
    },
    async urlCard(href) {
      try {
        const res = await fetch(href, { signal: AbortSignal.timeout(URL_CARD_TIMEOUT_MS), headers: { "User-Agent": "Itoguchi URL card" } });
        if (!res.ok) return { title: { state: "failed", value: { message: `HTTP ${res.status}` } }, icon: { state: "not-requested" } };
        const title = JSON.parse(raw.interpretUrlCardPage(await res.text())) as string | null;
        return { title: title ? { state: "available", value: title } : { state: "missing" }, icon: { state: "not-requested" } };
      } catch (error) {
        return { title: { state: "failed", value: { message: String(error) } }, icon: { state: "not-requested" } };
      }
    },
    markdownToHtml,
  };
}

/**
 * 投稿を準備してD1に残す。先に「試した」印を置いてから準備するので、計算の上限で止まっても、その投稿は通常のMarkdownで描かれ、
 * 開くたびに準備をやり直して止まり続けることはない。失敗は投稿を妨げず、記録だけ残す。
 */
export async function preparePost(env: PrepareEnv, post: { seq: number; author: string; body: string }): Promise<void> {
  if (post.author === OWNER) return;
  if (!(await db.claimPreparation(env.DB, post.seq))) return;
  try {
    const prepared = await prepareBody(yomilo(), post.body, host(env));
    await db.savePrepared(env.DB, post.seq, JSON.stringify(prepared));
  } catch (error) {
    console.error("prepare failed", post.seq, error);
  }
}

/** 画面へ返す投稿に、描画準備を添える。準備していない古い投稿は、少しずつここで準備する。 */
export async function withPrepared<T extends { seq: number; author: string; body: string }>(env: PrepareEnv, posts: T[]): Promise<(T & { prepared: unknown })[]> {
  let found = await db.readPrepared(env.DB, posts.map((p) => p.seq));
  const missing = posts.filter((p) => p.author !== OWNER && !found.has(p.seq)).slice(0, BACKFILL_PER_REQUEST);
  if (missing.length > 0) {
    for (const p of missing) await preparePost(env, p);
    found = await db.readPrepared(env.DB, posts.map((p) => p.seq));
  }
  return posts.map((p) => {
    const prepared = found.get(p.seq);
    return { ...p, prepared: prepared ? JSON.parse(prepared) : null };
  });
}
