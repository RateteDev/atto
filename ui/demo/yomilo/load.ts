// Artifactのデモは外へ取りに行けないので、gzipして埋め込んだyomiloのWASMをブラウザの中で動かす。
import { wrapYomilo, type YomiloApi } from "../../article/prepare";
import { YOMILO_WASM_GZ_BASE64 } from "./wasm-gz";
import * as raw from "../../../shared/yomilo/yomilo_wasm.js";

export async function loadYomilo(): Promise<YomiloApi> {
  const gz = Uint8Array.from(atob(YOMILO_WASM_GZ_BASE64), (c) => c.charCodeAt(0));
  const bytes = await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  raw.initSync({ module: bytes });
  return wrapYomilo(raw);
}
