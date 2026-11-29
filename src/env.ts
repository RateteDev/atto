// サーバーの設定と、プロセスに1つずつ置く部品。設定は環境変数から読み、必須の値が欠けていたら起動のときに失敗させる。
import type { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { Files } from "./files";
import { Hub } from "./hub";
import { log } from "./log";
import { readServiceAccount, type ServiceAccount } from "./push";
import { migrate, openDatabase } from "./sqlite";

export type Env = {
  PORT: number;
  DB: Database;
  FILES: Files;
  HUB: Hub;
  /** 所有者のアクセスキーの SHA-256（16進）。キーそのものはサーバーに置かない。 */
  ACCESS_KEY_HASH: string;
  /** エージェントへ渡すURL（書き込み先・待つ先）の頭。トンネルの内側では要求のURLが公開の形と違うので、公開のオリジンを設定で受ける。 */
  ORIGIN: string;
  /** 通知を送るFirebaseのサービスアカウント。設定が無ければ通知は送らず、画面の繋がりと待つ側への知らせだけが動く。 */
  FCM: ServiceAccount | undefined;
};

const REQUIRED = ["PORT", "ITOGUCHI_DATA_DIR", "ITOGUCHI_ACCESS_KEY_HASH", "ITOGUCHI_URL"] as const;
const ROOT = join(import.meta.dir, "..");

export function loadEnv(): Env {
  const missing = REQUIRED.filter((name) => !process.env[name]?.trim());
  if (missing.length > 0) throw new Error(`required environment variables are not set: ${missing.join(", ")}`);
  const value = Object.fromEntries(REQUIRED.map((name) => [name, process.env[name]!.trim()])) as Record<(typeof REQUIRED)[number], string>;
  const port = Number(value.PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`PORT must be a port number, got ${value.PORT}`);
  if (!/^[0-9a-f]{64}$/.test(value.ITOGUCHI_ACCESS_KEY_HASH)) throw new Error("ITOGUCHI_ACCESS_KEY_HASH must be 64 lowercase hex characters (the SHA-256 of the access key)");

  const url = new URL(value.ITOGUCHI_URL);
  if (url.pathname !== "/" || url.search || url.hash) throw new Error(`ITOGUCHI_URL must be an origin without a path, got ${value.ITOGUCHI_URL}`);

  const dir = value.ITOGUCHI_DATA_DIR;
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = openDatabase(join(dir, "itoguchi.sqlite"));
  migrate(db, join(ROOT, "migrations"));
  const fcmFile = process.env.FCM_SERVICE_ACCOUNT_FILE?.trim();
  if (!fcmFile) log.warn("FCM_SERVICE_ACCOUNT_FILE is not set; push notifications are disabled");
  return { FCM: fcmFile ? readServiceAccount(fcmFile) : undefined, PORT: port, DB: db, FILES: new Files(dir), HUB: new Hub(), ACCESS_KEY_HASH: value.ITOGUCHI_ACCESS_KEY_HASH, ORIGIN: url.origin };
}
