// Artifactのデモは外へ取りに行けないため、yomiloのWASMをgzipしてbase64で埋め込む。
import { gzipSync } from "node:zlib";

const wasm = await Bun.file(Bun.resolveSync("@yomilo/wasm/yomilo_wasm_bg.wasm", import.meta.dir)).bytes();
await Bun.write(
  new URL("../ui/demo/yomilo/wasm-gz.ts", import.meta.url),
  `// yomiloのWASMをgzipしてbase64にしたもの。tools/build-yomilo-demo.ts が作る。\nexport const YOMILO_WASM_GZ_BASE64 = "${Buffer.from(gzipSync(wasm, { level: 9 })).toString("base64")}";\n`,
);
