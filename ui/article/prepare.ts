// 投稿の本文を、画面が描く描画用文書へ準備する。Meplyのハーネスの prepareAnswer と同じ流れで、判断はYomiloに委ねる。
// この部品はサーバーで動かす（試作ではBunのサーバー、Artifactのデモではブラウザの中の代わりのサーバー）。
// 添付は本文から attachments/<ID>/<名前> の相対パスで参照し、素材の渡し方は呼び出し側が決める。
import type { MediaDelivery, PreparationInputs, RenderSegment } from "@yomilo/wasm";
import { normalizeStrictMarkdown } from "./strict-compat";
import type { ArticleYomilo } from "./yomilo";

export type PreparedBody = { segments: RenderSegment[]; rejected: { index: number; html: string }[] };

export type PrepareHost = {
  /** 本文が参照する画像・動画の渡し方。渡せないものはundefinedで、その部分は欠けた素材として描かれる。 */
  media(name: string, kind: "image" | "video"): Promise<MediaDelivery | undefined>;
  page(href: string): Promise<PreparationInputs["pages"][string]>;
  /** 規約に反した部分を通常のMarkdownとしてHTMLにする。 */
  markdownToHtml(source: string): string;
};

export async function prepareBody(yomilo: ArticleYomilo, body: string, host: PrepareHost): Promise<PreparedBody> {
  const { engine } = yomilo;
  const { segments } = yomilo.check(normalizeStrictMarkdown(body).text);
  const inputs = engine.defaultPreparationInputs();
  const jobs: Promise<void>[] = [];
  for (const item of segments) {
    if (item.content.kind === "rejected") continue;
    const need = engine.requiredInputs(item);
    for (const name of need.images) jobs.push(host.media(name, "image").then((d) => void (d && (inputs.images[name] = d))));
    for (const name of need.videos) jobs.push(host.media(name, "video").then((d) => void (d && (inputs.videos[name] = d))));
    for (const href of need.pages) jobs.push(host.page(href).then((c) => void (inputs.pages[href] = c)));
  }
  await Promise.all(jobs);
  return {
    segments: segments.map((item) => engine.prepareSegment(item, inputs)),
    rejected: segments.flatMap((item) =>
      item.content.kind === "rejected" ? [{ index: item.index, html: host.markdownToHtml(item.content.value.source) }] : [],
    ),
  };
}
