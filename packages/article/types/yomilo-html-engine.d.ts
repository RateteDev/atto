// 型の検査だけで使う、@yomilo/html/engine と @yomilo/html/directives/* の宣言。
// 本体はTypeScriptの原典のまま配られ、DOMとNodeの型を前提に書かれているため、サーバーの型の設定では原典を検査できない。
declare module "@yomilo/html/engine" {
  import type { RenderSegment } from "@yomilo/wasm";
  export type { RenderSegment };
  export type DirectiveHtml = (directive: never, context: never) => unknown[];
  export function renderArticleBody(segments: readonly RenderSegment[], directives: Readonly<Record<string, DirectiveHtml>>): { title: string | null; html: string };
}
