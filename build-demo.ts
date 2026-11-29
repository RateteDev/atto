import { yomiloRenderPlugin } from "./tools/yomilo-render-plugin";
import { buildVersion } from "./tools/version";

// Artifact版の束。markedとDOMPurifyはCDNのUMDを使うので、束には入れずに窓のグローバルへ繋ぐ。
const shim = (name: string) => new URL(`./ui/shims/${name}.ts`, import.meta.url).pathname;
const r = await Bun.build({
  entrypoints: ["./ui/demo/entry.ts"],
  outdir: "./dist-demo",
  minify: true,
  target: "browser",
  format: "esm",
  define: { __VERSION__: JSON.stringify(await buildVersion()) },
  plugins: [{ name: "cdn-globals", setup(b) {
    b.onResolve({ filter: /^marked$/ }, () => ({ path: shim("marked") }));
    b.onResolve({ filter: /^dompurify$/ }, () => ({ path: shim("dompurify") }));
  } }, yomiloRenderPlugin],
});
if (!r.success) { console.error(r.logs); process.exit(1); }
for (const o of r.outputs) console.log(o.path, o.size);
