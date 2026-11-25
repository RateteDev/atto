// 1行の知らせ。エージェントの側の仕組み（ターンを動かす常駐のプログラムなど）が、発言ではない経過をAPIキーでスレッドへ残す。
import { AuthError } from "./auth";

/** 知らせの幅の上限。全角1・半角0.5で数え、狭い画面でも送り主と知らせを1行に収めるための値である。Meplyの区切り通知と同じ数え方をする。 */
const NOTICE_WIDTH = 20;

/** 半角として0.5に数える文字。印字できるASCIIと半角カナだけで、幅の曖昧な文字は1に寄せる。 */
const isHalfWidth = (codePoint: number) => (codePoint >= 0x20 && codePoint <= 0x7e) || (codePoint >= 0xff61 && codePoint <= 0xff9f);

/** 知らせの本文を検査し、前後の空白を除いたものを返す。切り詰めず、満たさなければ理由を返して断る。 */
export function checkNotice(raw: unknown): string {
  if (typeof raw !== "string") throw new AuthError(400, "text is required");
  if (/[\p{Cc}\p{Zl}\p{Zp}]/u.test(raw)) throw new AuthError(400, "text must not contain line breaks or control characters");
  const text = raw.trim();
  if (!text) throw new AuthError(400, "text is required");
  let halves = 0;
  for (const char of text) halves += isHalfWidth(char.codePointAt(0)!) ? 1 : 2;
  if (halves > NOTICE_WIDTH * 2) {
    throw new AuthError(400, `text is too long: ${halves / 2} of ${NOTICE_WIDTH} (full-width characters count 1, ASCII and half-width kana count 0.5). Shorten it`);
  }
  return text;
}
