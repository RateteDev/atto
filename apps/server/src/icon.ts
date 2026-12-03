// 参加者のアイコンを置く処理。所有者が画面から替える口と、エージェントのローカルの受け口が起動のときに送る口が、同じ書き方を使う。
import { sha256 } from "@itoguchi/shared/access-key";
import { MAX_ICON_BYTES } from "@itoguchi/shared/profile";
import * as db from "./db";
import type { Env } from "./env";
import { HttpError } from "./http-error";

/**
 * 画像をアイコンとして置く。同じ画像なら何も書き換えず false を返し、違えば置いて true を返す。
 * 画像でない種類と、空のものと、大きすぎるものは断る。
 */
export async function saveIcon(env: Pick<Env, "DB" | "FILES" | "HUB">, participant: db.Participant, mime: string, bytes: ArrayBuffer): Promise<boolean> {
  if (!mime.startsWith("image/")) throw new HttpError(400, "icon must be an image");
  if (bytes.byteLength === 0) throw new HttpError(400, "icon is empty");
  if (bytes.byteLength > MAX_ICON_BYTES) throw new HttpError(413, "icon is too large");
  const hash = sha256(new Uint8Array(bytes));
  if (participant.icon_sha256 === hash) return false;
  await env.FILES.put("icons", participant.id, bytes);
  db.setParticipantIcon(env.DB, participant.id, hash, mime);
  env.HUB.publish({ type: "participants" });
  return true;
}
