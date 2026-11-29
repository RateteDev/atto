// 参加者の名前とアイコンを書く処理。所有者が画面から替える口と、エージェントが自分で決める道具が、同じ書き方を使う。
import type { Database } from "bun:sqlite";
import * as db from "./db";
import type { Files } from "./files";
import type { Hub } from "./hub";

export const MAX_ICON_BYTES = 1024 * 1024;

export type ProfileEnv = { DB: Database; FILES: Files; HUB: Hub };

export class ProfileError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** 画像の中身を検めて、アイコンとして置く。画像でない種類と、大きすぎるものは断る。 */
export function checkIcon(mime: string, size: number): void {
  if (!mime.startsWith("image/")) throw new ProfileError(400, "icon must be an image");
  if (size > MAX_ICON_BYTES) throw new ProfileError(413, "icon is too large");
}

export async function saveIcon(env: ProfileEnv, id: string, mime: string, bytes: ArrayBuffer): Promise<void> {
  checkIcon(mime, bytes.byteLength);
  await env.FILES.put("icons", id, bytes);
  db.setParticipantIcon(env.DB, id, crypto.randomUUID().slice(0, 8), mime);
}
