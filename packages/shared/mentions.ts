export const OWNER_ALIAS = "owner";

export type Callable = { id: string; name: string; kind: "owner" | "agent" };

export type Mention = { start: number; end: number; id: string; alias: boolean };
export type Undelimited = { start: number; end: number; next: string };
export type Unknown = { start: number; end: number };
export type Scan = { mentions: Mention[]; undelimited: Undelimited[]; unknown: Unknown[] };

const MASK = "\u0001";
const DELIMITERS = new Set([" ", "\n", "\r"]);
const NAME_CHARACTER = /^[A-Za-z0-9_-]$/;
const ADDRESS_CHARACTER = /[A-Za-z0-9._+-]/;
const FENCE_OPEN = /^[ \t>]*(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE = /^[ \t>]*(`{3,}|~{3,})[ \t\r]*$/;
const URL_TEXT = /\bhttps?:\/\/[^\s<>"'()（）「」【】\u0001]+/g;
const UNKNOWN_TOKEN = /^[^\s@\u0001]+/;

const mask = (text: string) => text.replace(/[^\n]/g, MASK);

function maskInlineCode(block: string): string {
  const runs = [...block.matchAll(/`+/g)];
  let out = "";
  let copied = 0;
  for (let i = 0; i < runs.length; i++) {
    const open = runs[i]!;
    const close = runs.findIndex((run, j) => j > i && run[0].length === open[0].length);
    if (close < 0) continue;
    const end = runs[close]!.index + runs[close]![0].length;
    out += block.slice(copied, open.index) + mask(block.slice(open.index, end));
    copied = end;
    i = close;
  }
  return out + block.slice(copied);
}

function maskNonMentions(body: string): string {
  const out: string[] = [];
  let block: string[] = [];
  let fence: { char: string; length: number } | undefined;
  const flush = () => {
    if (block.length > 0) out.push(maskInlineCode(block.join("\n")));
    block = [];
  };
  for (const line of body.split("\n")) {
    if (fence) {
      const close = FENCE_CLOSE.exec(line)?.[1];
      if (close && close[0] === fence.char && close.length >= fence.length) fence = undefined;
      out.push(mask(line));
      continue;
    }
    const open = FENCE_OPEN.exec(line);
    if (open && !(open[1]![0] === "`" && open[2]!.includes("`"))) {
      flush();
      fence = { char: open[1]![0]!, length: open[1]!.length };
      out.push(mask(line));
      continue;
    }
    if (line.trim()) block.push(line);
    else {
      flush();
      out.push(line);
    }
  }
  flush();
  return out.join("\n").replace(URL_TEXT, mask);
}

function targetsOf(callables: readonly Callable[]) {
  const owner = callables.find((c) => c.kind === "owner");
  return [
    ...callables.map((c) => ({ id: c.id, name: c.name, alias: false })),
    ...(owner && owner.name.toLowerCase() !== OWNER_ALIAS ? [{ id: owner.id, name: OWNER_ALIAS, alias: true }] : []),
  ]
    .filter((t) => t.name)
    .sort((a, b) => b.name.length - a.name.length);
}

export function scanMentions(body: string, callables: readonly Callable[]): Scan {
  const text = maskNonMentions(body);
  const targets = targetsOf(callables);
  const scan: Scan = { mentions: [], undelimited: [], unknown: [] };
  for (let start = text.indexOf("@"); start >= 0; start = text.indexOf("@", start + 1)) {
    const after = start + 1;
    let known = false;
    for (const target of targets) {
      const end = after + target.name.length;
      if (text.slice(after, end).toLowerCase() !== target.name.toLowerCase()) continue;
      known = true;
      const next = text[end];
      if (next === undefined || DELIMITERS.has(next)) scan.mentions.push({ start, end, id: target.id, alias: target.alias });
      else if (NAME_CHARACTER.test(next)) continue;
      else scan.undelimited.push({ start, end, next: next === MASK ? body[end]! : next });
      break;
    }
    if (known || ADDRESS_CHARACTER.test(text[start - 1] ?? "")) continue;
    const token = UNKNOWN_TOKEN.exec(text.slice(after))?.[0];
    if (!token) continue;
    const end = after + token.length;
    if (text[end] === undefined || DELIMITERS.has(text[end]!)) scan.unknown.push({ start, end });
  }
  return scan;
}

export const mentionedIds = (body: string, callables: readonly Callable[]): string[] => [...new Set(scanMentions(body, callables).mentions.map((m) => m.id))];

export function showOwnerAlias(body: string, callables: readonly Callable[]): string {
  const owner = callables.find((c) => c.kind === "owner");
  if (!owner) return body;
  return scanMentions(body, callables)
    .mentions.filter((m) => m.alias)
    .reduceRight((text, m) => `${text.slice(0, m.start)}@${owner.name}${text.slice(m.end)}`, body);
}

export function sameMentions(before: string, after: string, callables: readonly Callable[]): boolean {
  const key = (body: string) => mentionedIds(body, callables).sort().join("\n");
  return key(before) === key(after);
}
