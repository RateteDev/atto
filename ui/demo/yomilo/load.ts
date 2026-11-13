// ブラウザでyomiloのWASMを動かす。Node向けの @yomilo/wasm と同じ呼び方（JSONの出し入れ）に包む。
import type { YomiloApi } from "../../article/prepare";
import { YOMILO_WASM_GZ_BASE64 } from "./wasm-gz";
import * as raw from "./yomilo_wasm.js";

export async function loadYomilo(): Promise<YomiloApi> {
  const gz = Uint8Array.from(atob(YOMILO_WASM_GZ_BASE64), (c) => c.charCodeAt(0));
  const bytes = await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  raw.initSync({ module: bytes });
  return {
    segment: (source, cursor, input) => JSON.parse(raw.segment(source, JSON.stringify(cursor), input)),
    requiredInputs: (segment) => JSON.parse(raw.requiredInputs(JSON.stringify(segment))),
    prepareSegment: (segment, inputs) => JSON.parse(raw.prepareSegment(JSON.stringify(segment), JSON.stringify(inputs))),
    defaultPreparationInputs: () => JSON.parse(raw.defaultPreparationInputs()),
  };
}
