// 型の検査だけで使う、@yomilo/html/engine の宣言。
// 本体はTypeScriptの原典のまま配られ、DOMとNodeの型を前提に書かれているため、Workerの型の設定では原典を検査できない。
// Workerの束ねる処理（wrangler）はこのファイルを使わず、原典をそのまま束ねる。
declare module "@yomilo/html/engine" {
  export function renderArticleBody(segments: readonly unknown[]): { title: string | null; html: string };
}
