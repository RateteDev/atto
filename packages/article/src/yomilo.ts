import { createYomilo, type Yomilo } from "@yomilo/core";
import { callout } from "@yomilo/directives/callout";
import { codeGroup } from "@yomilo/directives/code-group";
import { image } from "@yomilo/directives/image";
import { svg } from "@yomilo/directives/svg";
import { tweetCard } from "@yomilo/directives/tweet-card";
import { urlCard } from "@yomilo/directives/url-card";
import { video } from "@yomilo/directives/video";
import { calloutHtml } from "@yomilo/html/directives/callout";
import { codeGroupHtml } from "@yomilo/html/directives/code-group";
import { imageHtml } from "@yomilo/html/directives/image";
import { svgHtml } from "@yomilo/html/directives/svg";
import { tweetCardHtml } from "@yomilo/html/directives/tweet-card";
import { urlCardHtml } from "@yomilo/html/directives/url-card";
import { videoHtml } from "@yomilo/html/directives/video";
import { type DirectiveHtml, type RenderSegment, renderArticleBody } from "@yomilo/html/engine";
import type { Engine } from "@yomilo/wasm/web";

const directives = [callout, codeGroup, svg, image, video, urlCard, tweetCard] as const;

export type ArticleYomilo = Yomilo<(typeof directives)[number]["name"]>;

const renderers: { readonly [K in (typeof directives)[number]["name"]]: DirectiveHtml } = {
  callout: calloutHtml,
  "code-group": codeGroupHtml,
  svg: svgHtml,
  image: imageHtml,
  video: videoHtml,
  "url-card": urlCardHtml,
  "tweet-card": tweetCardHtml,
};

export function createArticleYomilo(engine: Engine): ArticleYomilo {
  return createYomilo({ engine, directives, rules: [] });
}

export function renderArticle(segments: RenderSegment[]): ReturnType<typeof renderArticleBody> {
  return renderArticleBody(segments, renderers);
}
