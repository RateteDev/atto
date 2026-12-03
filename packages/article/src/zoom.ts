import { blockOf, defineRule } from "@yomilo/core";

const ZOOMABLE = new Set(["image", "svg"]);

export const zoomAll = defineRule({
  name: "zoom-all",
  segment: (segment, report) => {
    const block = blockOf(segment);
    if (block?.kind !== "directive" || !ZOOMABLE.has(block.value.name)) return;
    const { attributes } = block.value;
    const zoom = attributes.find((a) => a.name === "zoom");
    if (zoom?.value.kind === "boolean" && zoom.value.value) return;
    const written = attributes.filter((a) => a.span.start.byteOffset > segment.span.start.byteOffset);
    const last = written.reduce((end, a) => (a.span.end.byteOffset > end.byteOffset ? a.span.end : end), segment.span.start);
    if (last === segment.span.start) return;
    report("Images and figures are always zoomable on this board", { span: { start: last, end: last }, text: " zoom" });
  },
});
