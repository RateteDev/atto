// Artifact版の束。markedとDOMPurifyはCDNのUMDを使うので、束には入れずに窓のグローバルへ繋ぐ。
const shim = (name: string) => new URL(`./ui/shims/${name}.ts`, import.meta.url).pathname;
const r = await Bun.build({
  entrypoints: ["./ui/demo/entry.ts"],
  outdir: "./dist-demo",
  minify: true,
  target: "browser",
  format: "esm",
  plugins: [{ name: "cdn-globals", setup(b) {
    b.onResolve({ filter: /^marked$/ }, () => ({ path: shim("marked") }));
    b.onResolve({ filter: /^dompurify$/ }, () => ({ path: shim("dompurify") }));
    // Yomiloの描画部はBufferを参照し、ブラウザには無い。Meplyの画面と同じく、このモジュールの中だけで代わりを置く。
    b.onLoad({ filter: /render-engine-article\.ts$/ }, async (args) => ({
      contents: `const Buffer = { from: (value: string, _encoding: "utf8") => new TextEncoder().encode(value) };\n${await Bun.file(args.path).text()}`,
      loader: "ts",
    }));
  } }],
});
if (!r.success) { console.error(r.logs); process.exit(1); }
for (const o of r.outputs) console.log(o.path, o.size);
