// 本番の画面の束。yomiloの描画部はブラウザに無い Buffer を使うので、差し替えて束ねる。
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { appIconSvg } from "./tools/app-icon";
import { yomiloRenderPlugin } from "./tools/yomilo-render-plugin";
import { buildVersion } from "./tools/version";

const outdir = join(import.meta.dir, "public");
for (const name of readdirSync(outdir)) if (name !== "index.html") rmSync(join(outdir, name));

const r = await Bun.build({
  entrypoints: [join(import.meta.dir, "src", "main.ts")],
  outdir,
  minify: true,
  splitting: true,
  target: "browser",
  define: { __VERSION__: JSON.stringify(await buildVersion()) },
  plugins: [yomiloRenderPlugin],
});
if (!r.success) {
  console.error(r.logs);
  process.exit(1);
}
for (const o of r.outputs) console.log(o.path, o.size);
await Bun.write(join(outdir, "icon.svg"), await appIconSvg());
await Bun.write(
  join(outdir, "manifest.webmanifest"),
  JSON.stringify({
    name: "Itoguchi",
    short_name: "Itoguchi",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#000000",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
  }),
);
