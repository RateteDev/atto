// Artifactのデモは外へ取りに行けないので、gzipして埋め込んだyomiloのWASMをブラウザの中で動かす。
import { createYomilo, type Yomilo } from "@yomilo/wasm/web";
import { YOMILO_WASM_GZ_BASE64 } from "./wasm-gz";

export async function loadYomilo(): Promise<Yomilo> {
  const gz = Uint8Array.from(atob(YOMILO_WASM_GZ_BASE64), (c) => c.charCodeAt(0));
  const bytes = await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  return createYomilo(bytes);
}
