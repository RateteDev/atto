import type { IconName } from "../components/Icon";

/**
 * 頭に種類を書いたタグ（github:owner/repo）の、種類ごとのアイコン。知っている種類だけ頭をアイコンに替え、残りの部分を名前として見せる。
 * 知らない種類は、書かれたとおりの文字で見せる。
 */
const KINDS: Record<string, IconName> = { github: "github" };

export type TagView = { icon: IconName | null; label: string };

export function tagView(tag: string): TagView {
  const m = /^([a-z][\w-]*):(.+)$/i.exec(tag);
  const icon = m ? KINDS[m[1]!.toLowerCase()] : undefined;
  return icon ? { icon, label: m![2]! } : { icon: null, label: tag };
}

/** 種類の付いたタグを先に、その中は名前の順に並べる。 */
export function sortTags(tags: Iterable<string>): string[] {
  return [...tags].sort((a, b) => Number(tagView(b).icon !== null) - Number(tagView(a).icon !== null) || a.localeCompare(b));
}
