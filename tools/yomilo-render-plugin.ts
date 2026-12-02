import type { BunPlugin } from "bun";

/**
 * yomiloの描画部（@yomilo/html の render-parts）は、コードの色付けの位置をUTF-8で数えるため Buffer を参照し、ブラウザには無い。
 * Meplyの画面と同じく、そのモジュールの中だけで代わりを置き、ページ全体には Buffer を生やさない。
 */
export const yomiloRenderPlugin: BunPlugin = {
  name: "yomilo-render-buffer",
  setup(b) {
    b.onLoad({ filter: /@yomilo\/html\/src\/render-parts\.ts$/ }, async (args) => ({
      contents: `const Buffer = { from: (value: string, _encoding: "utf8") => new TextEncoder().encode(value) };\n${await Bun.file(args.path).text()}`,
      loader: "ts",
    }));
  },
};
