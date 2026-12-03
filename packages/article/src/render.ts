import { calloutHtml } from "@yomilo/html/directives/callout";
import { codeGroupHtml } from "@yomilo/html/directives/code-group";
import { imageHtml } from "@yomilo/html/directives/image";
import { svgHtml } from "@yomilo/html/directives/svg";
import { tweetCardHtml } from "@yomilo/html/directives/tweet-card";
import { urlCardHtml } from "@yomilo/html/directives/url-card";
import { videoHtml } from "@yomilo/html/directives/video";
import { type DirectiveHtml, type RenderArticleBodyResult, type RenderSegment, renderArticleBody } from "@yomilo/html";

export const renderers = {
  callout: calloutHtml,
  "code-group": codeGroupHtml,
  svg: svgHtml,
  image: imageHtml,
  video: videoHtml,
  "url-card": urlCardHtml,
  "tweet-card": tweetCardHtml,
} as const satisfies Record<string, DirectiveHtml>;

export function renderArticle(segments: RenderSegment[]): RenderArticleBodyResult {
  return renderArticleBody(segments, renderers);
}
