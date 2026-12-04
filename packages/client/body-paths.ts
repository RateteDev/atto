// 本文の ::image・::video・::file に書かれた手元のファイルのパスを見つけて書き換える。
// 送る前の本文の読み書きだけを扱い、ファイルを読む・上げる処理は packages/client/attachments.ts が持つ。
import { attachmentPath } from "@atto/shared/attachments";

export type LocalReference = {
  /** 本文の行番号（1から）。 */
  line: number;
  kind: "image" | "video" | "file";
  /** 本文に書かれたままのパス。 */
  path: string;
  /** ::file の label。 */
  label?: string;
};

export type BodyProblem = { line: number; message: string };

/** 手元のファイルを指すとみなす src の頭。それ以外（attachments/… やURL）は読み替えず、サーバーが確かめる。 */
const LOCAL_PATH = /^(?:\.\.?\/|\/|~\/)/;
const DIRECTIVE = /^::(image|video|file)\{(.*)\}\s*$/;
const FENCE_OPEN = /^[ \t]*(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE = /^[ \t]*(`{3,}|~{3,})\s*$/;
const ATTRIBUTE = /([A-Za-z][\w-]*)(?:="([^"]*)")?(?=\s|$)/y;

type Attribute = { name: string; value: string | undefined; valueStart: number; valueEnd: number };

/** `name="value"` と値のない `name` の並びを読む。読めない書き方なら undefined を返す。位置は attrs の中の文字の位置である。 */
function parseAttributes(attrs: string): Attribute[] | undefined {
  const found: Attribute[] = [];
  let at = 0;
  for (;;) {
    while (/\s/.test(attrs[at] ?? "")) at++;
    if (at >= attrs.length) return found;
    ATTRIBUTE.lastIndex = at;
    const m = ATTRIBUTE.exec(attrs);
    if (!m) return undefined;
    const valueStart = at + m[1].length + 2;
    found.push({ name: m[1], value: m[2], valueStart, valueEnd: valueStart + (m[2]?.length ?? 0) });
    at = ATTRIBUTE.lastIndex;
  }
}

type Located = LocalReference & { srcStart: number; srcEnd: number };

/** コードの囲みの中を除いて、手元のファイルを指す行を集める。 */
function locate(body: string): { found: Located[]; problems: BodyProblem[] } {
  const found: Located[] = [];
  const problems: BodyProblem[] = [];
  let fence: { char: string; length: number } | undefined;
  body.split("\n").forEach((text, index) => {
    const line = index + 1;
    if (fence) {
      const close = FENCE_CLOSE.exec(text)?.[1];
      if (close && close[0] === fence.char && close.length >= fence.length) fence = undefined;
      return;
    }
    const open = FENCE_OPEN.exec(text);
    // バッククォートの囲みの題には、バッククォートを書けない。書いてあれば囲みではなく、行の中のコードである。
    if (open && !(open[1][0] === "`" && open[2].includes("`"))) {
      fence = { char: open[1][0], length: open[1].length };
      return;
    }
    const directive = DIRECTIVE.exec(text);
    if (!directive) return;
    const kind = directive[1] as LocalReference["kind"];
    const attrsOffset = `::${kind}{`.length;
    const attributes = parseAttributes(directive[2]);
    const src = attributes?.find((a) => a.name === "src");
    if (!attributes || src?.value === undefined) {
      // ::file は手元のパスを要るので、読めなければここで断る。::image と ::video の誤りはサーバーが行つきで返す。
      if (kind === "file") problems.push({ line, message: '::file needs src="…" with a path starting with ./, ../, / or ~/' });
      return;
    }
    if (!LOCAL_PATH.test(src.value)) {
      if (kind === "file") problems.push({ line, message: `::file src must be a path starting with ./, ../, / or ~/, got ${src.value}` });
      return;
    }
    found.push({
      line,
      kind,
      path: src.value,
      label: attributes.find((a) => a.name === "label")?.value,
      srcStart: attrsOffset + src.valueStart,
      srcEnd: attrsOffset + src.valueEnd,
    });
  });
  return { found, problems };
}

/** 本文が指す手元のファイルと、書き方の誤りの行。 */
export function localReferences(body: string): { references: LocalReference[]; problems: BodyProblem[] } {
  const { found, problems } = locate(body);
  return { references: found.map(({ srcStart: _s, srcEnd: _e, ...reference }) => reference), problems };
}

/**
 * 手元のファイルを指す行を、上げた添付を指す形へ書き換える。upload は、パスごとの添付のIDと名前を返す。
 * ::image と ::video は src だけを替え、::file は Markdown のリンクにする。
 */
export function rewriteBody(body: string, upload: (path: string) => { id: string; name: string }): string {
  const lines = body.split("\n");
  for (const ref of locate(body).found) {
    const { id, name } = upload(ref.path);
    const text = lines[ref.line - 1];
    lines[ref.line - 1] =
      ref.kind === "file"
        ? `[${(ref.label?.trim() || name).replace(/[[\]]/g, "")}](${attachmentPath(id, name)})${text.endsWith("\r") ? "\r" : ""}`
        : text.slice(0, ref.srcStart) + attachmentPath(id, name) + text.slice(ref.srcEnd);
  }
  return lines.join("\n");
}
