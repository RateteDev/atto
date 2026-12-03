import type { RenderSegment, Segment } from "@yomilo/core";
import type { ArticleHost, ArticleYomilo } from "./yomilo";

export type PreparedBody = { version: string; segments: RenderSegment[]; rejected: { index: number; html: string }[] };

export async function prepareSegments(
  yomilo: ArticleYomilo,
  segments: readonly Segment[],
  host: ArticleHost,
  markdownToHtml: (source: string) => string,
  version: string,
): Promise<PreparedBody> {
  return {
    version,
    segments: await yomilo.prepare(segments, host),
    rejected: segments.flatMap((item) =>
      item.content.kind === "rejected" ? [{ index: item.index, html: markdownToHtml(item.content.value.source) }] : [],
    ),
  };
}
