import { createYomilo } from "@yomilo/core";
import { callout } from "@yomilo/directives/callout";
import { codeGroup } from "@yomilo/directives/code-group";
import { fold } from "@yomilo/directives/fold";
import { image } from "@yomilo/directives/image";
import { svg } from "@yomilo/directives/svg";
import { tweetCard } from "@yomilo/directives/tweet-card";
import { urlCard } from "@yomilo/directives/url-card";
import { video } from "@yomilo/directives/video";
import { svgColors } from "@yomilo/rules/svg-colors";
import { zoomAll } from "./zoom";

export function createArticleYomilo() {
  return createYomilo({ directives: [callout, codeGroup, fold, svg, image, video, urlCard, tweetCard], rules: [svgColors, zoomAll] });
}

export type ArticleYomilo = ReturnType<typeof createArticleYomilo>;
export type ArticleHost = Parameters<ArticleYomilo["prepare"]>[1];
