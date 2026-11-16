// 本文の@呼びかけを見つける。サーバーが誰を起こすか・連携へ誰が呼ばれたと知らせるかと、画面が呼びかけに色を付けるのに、同じ判定を使う。
// 参加者の今の名前と一致するものだけを拾い、英字の大小を区別しない。
// 名前の直後に英数字・_・- が続くものは別の名前の一部とみなし、「@claude-code」で「claude」を呼ばない。
// 長い名前を先に試し、「@Claude Code」を「Claude」と取り違えない。

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function mentionPattern(names: readonly string[]): RegExp | null {
  const sorted = [...new Set(names)].filter(Boolean).sort((a, b) => b.length - a.length);
  if (sorted.length === 0) return null;
  return new RegExp(`@(${sorted.map(escapeRegExp).join("|")})(?![\\w-])`, "gi");
}

/** 本文が呼んでいる名前。names の中の書き方で、重なりを除いて返す。 */
export function mentionedNames(body: string, names: readonly string[]): string[] {
  const pattern = mentionPattern(names);
  if (!pattern) return [];
  const byKey = new Map(names.map((n) => [n.toLowerCase(), n]));
  return [...new Set([...body.matchAll(pattern)].flatMap((m) => byKey.get(m[1]!.toLowerCase()) ?? []))];
}

/** 2つの本文が呼びかける相手の顔ぶれが同じか。同じ相手の呼びかけの位置や回数と、英字の大小は問わない。投稿を直すときに、呼びかける相手が変わらないことの判定に使う。 */
export function sameMentions(before: string, after: string, names: readonly string[]): boolean {
  const key = (body: string) => mentionedNames(body, names).map((name) => name.toLowerCase()).sort().join("\n");
  return key(before) === key(after);
}
