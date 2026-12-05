import { calloutHtml } from "@yomilo/html/directives/callout";
import { codeGroupHtml } from "@yomilo/html/directives/code-group";
import { foldHtml } from "@yomilo/html/directives/fold";
import { imageHtml } from "@yomilo/html/directives/image";
import { svgHtml } from "@yomilo/html/directives/svg";
import { tweetCardHtml } from "@yomilo/html/directives/tweet-card";
import { urlCardHtml } from "@yomilo/html/directives/url-card";
import { videoHtml } from "@yomilo/html/directives/video";
import { createHtmlRenderer, type DirectiveHtml, type RenderedArticle, type RenderSegment } from "@yomilo/html";

export function createRenderers(timeZone: string) {
  return {
    callout: calloutHtml,
    "code-group": codeGroupHtml,
    fold: foldHtml,
    svg: svgHtml,
    image: imageHtml,
    video: videoHtml,
    "url-card": urlCardHtml,
    "tweet-card": tweetCardHtml({ timeZone }),
  } as const satisfies Record<string, DirectiveHtml>;
}

export function renderArticle(segments: RenderSegment[], timeZone: string): RenderedArticle {
  const renderers = createRenderers(timeZone);
  return createHtmlRenderer({ directiveNames: Object.keys(renderers) }, renderers)(segments);
}
