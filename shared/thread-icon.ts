const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

const graphemes = (text: string): string[] => Array.from(segmenter.segment(text), (s) => s.segment);

export type CharacterProblem = "length" | "blank";

export function characterProblem(value: string): CharacterProblem | null {
  if (graphemes(value).length !== 1) return "length";
  if (/^[\s\p{Cc}\p{Cf}]+$/u.test(value)) return "blank";
  return null;
}

export const firstCharacter = (text: string): string => graphemes(text.trim())[0] ?? "";

const IMAGE_ICON = /^attachments\/(\w+)\/[^/?#]+$/;

export const iconAttachmentId = (icon: string): string | null => IMAGE_ICON.exec(icon)?.[1] ?? null;
