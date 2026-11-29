// 参加者の名前とアイコンを書く処理。所有者が画面から替える口と、エージェントが自分で決める道具が、同じ書き方を使う。
import type { Database } from "bun:sqlite";
import { cleanName } from "./auth";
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

/**
 * エージェントが自分の名前とアイコンを決める。決められるのは、所有者もエージェントも決めていない間の1回だけである。
 * 名前の重なりは確かめない。検めがすべて済んでから書き、名前だけが変わってアイコンで断られる状態を作らない。
 */
export async function setOwnProfile(
  env: ProfileEnv,
  me: db.Participant | null,
  input: { name?: string; icon?: { mime: string; bytes: ArrayBuffer } },
): Promise<{ name: string; icon: boolean }> {
  if (!me || me.kind !== "agent") throw new ProfileError(403, "only an agent sets its own name and icon; the owner uses the settings screen");
  if (me.profile_set) throw new ProfileError(409, "The name and icon were already set. The owner can change them in Itoguchi's settings.");
  if (input.name === undefined && !input.icon) throw new ProfileError(400, "give a name, an icon, or both");
  const name = input.name === undefined ? undefined : cleanName(input.name);
  if (input.icon) checkIcon(input.icon.mime, input.icon.bytes.byteLength);
  if (input.icon) await saveIcon(env, me.id, input.icon.mime, input.icon.bytes);
  if (name !== undefined) db.renameParticipant(env.DB, me.id, name);
  db.markProfileSet(env.DB, me.id);
  env.HUB.publish({ type: "participants" });
  return { name: db.getParticipant(env.DB, me.id)!.name, icon: Boolean(input.icon) };
}
