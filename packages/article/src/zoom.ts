import { defineRule } from "@yomilo/core";

const ZOOMABLE = new Set(["image", "svg"]);

export const zoomAll = defineRule({
  name: "zoom-all",
  segment: (segment, report) => {
    if (segment.type !== "block" || segment.node.type !== "directive" || !ZOOMABLE.has(segment.node.name)) return;
    const { attributes } = segment.node;
    if (attributes.find((a) => a.name === "zoom")?.value === true) return;
    const written = attributes.filter((a) => a.span.start.offset > segment.span.start.offset);
    const last = written.reduce((end, a) => (a.span.end.offset > end.offset ? a.span.end : end), segment.span.start);
    if (last === segment.span.start) return;
    report("Images and figures are always zoomable on this board", { span: { start: last, end: last }, text: " zoom" });
  },
});
