// 本番の画面の束。yomiloの描画部はブラウザに無い Buffer を使うので、Artifact版と同じ差し替えをして束ねる。
import { yomiloRenderPlugin } from "./tools/yomilo-render-plugin";
import { buildVersion } from "./tools/version";

const r = await Bun.build({
  entrypoints: ["./ui/main.ts"],
  outdir: "./public",
  minify: true,
  target: "browser",
  define: { __VERSION__: JSON.stringify(await buildVersion()) },
  plugins: [yomiloRenderPlugin],
});
if (!r.success) {
  console.error(r.logs);
  process.exit(1);
}
for (const o of r.outputs) console.log(o.path, o.size);
