// 最終回答をYomiloの厳格Markdownへ寄せる、限定的な下ごしらえ。
// 検査と構造化はYomiloを正とし、ここではフェンスの書き方だけを直す。コード本文は変えない。

const FENCE_OPEN = /^([ \t]{0,3})(`{3,}|~{3,})(.*?)\r?$/;
const GROUP_OPEN = /^:::code-group[ \t]*\r?$/;
const GROUP_CLOSE = /^:::[ \t]*\r?$/;

export type NormalizedStrictMarkdown = {
  text: string;
  changes: number;
};

/**
 * 言語名のないフェンスへの`text`の補完、コードグループ外のメタ情報の除去、
 * チルダフェンスのバックティックへの変換を行う。
 * コード本文は変更しない。
 */
export function normalizeStrictMarkdown(
  source: string,
): NormalizedStrictMarkdown {
  const lines = source.split("\n");
  const out: string[] = [];
  let groupDepth = 0;
  let changes = 0;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? "";
    const opening = fenceOpening(line);
    if (!opening) {
      if (GROUP_OPEN.test(line)) groupDepth++;
      else if (groupDepth > 0 && GROUP_CLOSE.test(line)) groupDepth--;
      out.push(line);
      continue;
    }
    const indent = opening[1] ?? "";
    const fence = opening[2] ?? "";
    const character = fence[0] ?? "`";
    const length = fence.length;
    const info = (opening[3] ?? "").trim();
    const closing = findClosing(lines, index + 1, character, length);
    if (closing === undefined) {
      out.push(...lines.slice(index));
      break;
    }
    const content = lines.slice(index + 1, closing);
    let newCharacter = character;
    let newLength = length;
    const backticks = longestBacktickRun(content);
    if (character === "~") {
      newCharacter = "`";
      newLength = Math.max(3, backticks + 1);
      changes++;
    } else if (backticks >= length) {
      // 本文に閉じと同じ長さのバックティックがあると、そこで閉じてしまう。
      newLength = Math.max(length, backticks + 1);
      changes++;
    }
    let newInfo = info;
    if (groupDepth === 0) {
      // グループ外の2語目以降は、Yomiloが受け付けないメタ情報である。
      newInfo = info.split(/\s+/).filter(Boolean)[0] ?? "text";
      if (newInfo !== info) changes++;
    }
    out.push(
      indent + newCharacter.repeat(newLength) + newInfo,
      ...content,
      indent + newCharacter.repeat(newLength),
    );
    index = closing;
  }
  return { text: out.join("\n"), changes };
}

/**
 * フェンスの開始行を返す。CommonMarkではバッククォートのフェンスの情報文字列にバッククォートを置けず、
 * 行頭のインラインコード（```code``` の続きの文）はフェンスではない。
 */
function fenceOpening(line: string): RegExpExecArray | null {
  const opening = FENCE_OPEN.exec(line);
  if (opening?.[2]?.startsWith("`") && opening[3]?.includes("`")) return null;
  return opening;
}

function findClosing(
  lines: readonly string[],
  start: number,
  character: string,
  length: number,
): number | undefined {
  const marker = character === "`" ? "`" : "~";
  const closing = new RegExp(`^[ \\t]{0,3}${marker}{${length},}[ \\t]*\\r?$`);
  for (let index = start; index < lines.length; index++) {
    if (closing.test(lines[index] ?? "")) return index;
  }
  return undefined;
}

function longestBacktickRun(lines: readonly string[]): number {
  let longest = 0;
  for (const line of lines) {
    for (const match of line.matchAll(/`+/g)) {
      longest = Math.max(longest, match[0].length);
    }
  }
  return longest;
}
