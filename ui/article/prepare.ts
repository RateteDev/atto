// 投稿の本文を、画面が描く描画用文書へ準備する。Meplyのハーネスの prepareAnswer と同じ流れで、判断はYomiloのWASMに委ねる。
// この部品はサーバーで動かす（試作ではWorker、Artifactのデモではブラウザの中の代わりのサーバー）。
// 添付は本文から attachments/<ID>/<名前> の相対パスで参照し、素材の渡し方は呼び出し側が決める。
import type { MediaDelivery, PreparationInputs, RenderSegment, Segment } from "@yomilo/wasm";
import { normalizeStrictMarkdown } from "./strict-compat";

type UrlCardFetch = PreparationInputs["urlCards"][string];

export type YomiloApi = {
  segment(source: string, cursor: null, input: "complete"): { segments: Segment[] };
  requiredInputs(segment: Segment): { images: string[]; videos: string[]; urlCards: string[]; tweetCards: string[] };
  prepareSegment(segment: Segment, inputs: unknown): RenderSegment;
  defaultPreparationInputs(): {
    images: Record<string, MediaDelivery>;
    videos: Record<string, MediaDelivery>;
    urlCards: Record<string, UrlCardFetch>;
    tweetCards: Record<string, unknown>;
  };
};

/** wasm-bindgen の読み込み口（文字列のJSONを出し入れする）。WorkerとArtifactのデモが同じものを使う。 */
type RawYomilo = {
  segment(source: string, cursor: string, input: string): string;
  requiredInputs(segment: string): string;
  prepareSegment(segment: string, inputs: string): string;
  defaultPreparationInputs(): string;
};

/** 読み込み口を、Node向けの @yomilo/wasm と同じ呼び方（値の出し入れ）に包む。 */
export function wrapYomilo(raw: RawYomilo): YomiloApi {
  return {
    segment: (source, cursor, input) => JSON.parse(raw.segment(source, JSON.stringify(cursor), input)),
    requiredInputs: (segment) => JSON.parse(raw.requiredInputs(JSON.stringify(segment))),
    prepareSegment: (segment, inputs) => JSON.parse(raw.prepareSegment(JSON.stringify(segment), JSON.stringify(inputs))),
    defaultPreparationInputs: () => JSON.parse(raw.defaultPreparationInputs()),
  };
}

export type PreparedBody = { segments: RenderSegment[]; rejected: { index: number; html: string }[] };

export type PrepareHost = {
  /** 本文が参照する画像・動画の渡し方。渡せないものはundefinedで、その部分は欠けた素材として描かれる。 */
  media(name: string, kind: "image" | "video"): Promise<MediaDelivery | undefined>;
  urlCard(href: string): Promise<UrlCardFetch>;
  /** 規約に反した部分を通常のMarkdownとしてHTMLにする。 */
  markdownToHtml(source: string): string;
};

export async function prepareBody(api: YomiloApi, body: string, host: PrepareHost): Promise<PreparedBody> {
  const source = normalizeStrictMarkdown(body).text;
  const segments = api.segment(source, null, "complete").segments;
  const inputs = api.defaultPreparationInputs();
  const jobs: Promise<void>[] = [];
  for (const item of segments) {
    if (item.content.kind === "rejected") continue;
    const need = api.requiredInputs(item);
    for (const name of need.images) jobs.push(host.media(name, "image").then((d) => void (d && (inputs.images[name] = d))));
    for (const name of need.videos) jobs.push(host.media(name, "video").then((d) => void (d && (inputs.videos[name] = d))));
    for (const href of need.urlCards) jobs.push(host.urlCard(href).then((c) => void (inputs.urlCards[href] = c)));
  }
  await Promise.all(jobs);
  return {
    segments: segments.map((item) => api.prepareSegment(item, inputs)),
    rejected: segments.flatMap((item) =>
      item.content.kind === "rejected" ? [{ index: item.index, html: host.markdownToHtml((item.content.value as { source: string }).source) }] : [],
    ),
  };
}
