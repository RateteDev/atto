import { createHash, randomBytes } from "node:crypto";

/** 所有者のアクセスキーを新しく作る。 */
export const newAccessKey = () => `itg_${randomBytes(24).toString("base64url")}`;

/** サーバーと鍵を作る道具が同じ値を使うよう、鍵のハッシュ（SHA-256の16進）はここだけで作る。サーバーに渡すのはこのハッシュだけである。アイコン画像の同一判定にも使う。 */
export const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
