// サーバーの設定と、プロセスに1つずつ置く部品。設定は環境変数から読み、必須の値が欠けていたら起動のときに失敗させる。
import type { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { isIP } from "node:net";
import { join } from "node:path";
import { EmbeddingIndex, readEmbedConfig, type EmbedConfig } from "./embed";
import { Files } from "./files";
import { Hub } from "./hub";
import { log } from "./log";
import { readServiceAccount, type ServiceAccount } from "./push";
import { applySchema, openDatabase } from "./sqlite";
import { readVoiceConfig, type VoiceConfig } from "./voice";

export type Env = {
  PORT: number;
  LISTEN_ADDRESS: string;
  DB: Database;
  FILES: Files;
  HUB: Hub;
  /** 所有者のアクセスキーの SHA-256（16進）。キーそのものはサーバーに置かない。 */
  ACCESS_KEY_HASH: string;
  /** エージェントへ渡す待つURLの頭。トンネルの内側では要求のURLが公開の形と違うので、公開のオリジンを設定で受ける。 */
  ORIGIN: string;
  /** 通知を送るFirebaseのサービスアカウント。設定が無ければ通知は送らず、画面の繋がりと待つ側への知らせだけが動く。 */
  FCM: ServiceAccount | undefined;
  /** 音声入力の認識先。設定が無ければ画面にマイクを出さない。 */
  VOICE: VoiceConfig | undefined;
  /** 埋め込み検索の推論先。設定が無ければ FTS5 のみで検索する。 */
  EMBED: EmbedConfig | undefined;
  EMBED_INDEX: EmbeddingIndex;
};

const REQUIRED = ["PORT", "ATTO_DATA_DIR", "ATTO_ACCESS_KEY_HASH", "ATTO_URL"] as const;
const ROOT = join(import.meta.dir, "..");

export function loadEnv(): Env {
  const missing = REQUIRED.filter((name) => !process.env[name]?.trim());
  if (missing.length > 0) throw new Error(`required environment variables are not set: ${missing.join(", ")}`);
  const value = Object.fromEntries(REQUIRED.map((name) => [name, process.env[name]!.trim()])) as Record<(typeof REQUIRED)[number], string>;
  const port = Number(value.PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`PORT must be a port number, got ${value.PORT}`);
  const listenAddress = process.env.ATTO_LISTEN_ADDRESS?.trim() || "127.0.0.1";
  if (isIP(listenAddress) === 0) throw new Error(`ATTO_LISTEN_ADDRESS must be an IP address, got ${listenAddress}`);
  if (!/^[0-9a-f]{64}$/.test(value.ATTO_ACCESS_KEY_HASH)) throw new Error("ATTO_ACCESS_KEY_HASH must be 64 lowercase hex characters (the SHA-256 of the access key)");

  const url = new URL(value.ATTO_URL);
  if (url.pathname !== "/" || url.search || url.hash) throw new Error(`ATTO_URL must be an origin without a path, got ${value.ATTO_URL}`);

  const dir = value.ATTO_DATA_DIR;
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = openDatabase(join(dir, "atto.sqlite"));
  applySchema(db, join(ROOT, "schema.sql"));
  const fcmFile = process.env.FCM_SERVICE_ACCOUNT_FILE?.trim();
  if (!fcmFile) log.warn("FCM_SERVICE_ACCOUNT_FILE is not set; push notifications are disabled");
  const voice = readVoiceConfig();
  const embed = readEmbedConfig();
  return { FCM: fcmFile ? readServiceAccount(fcmFile) : undefined, VOICE: voice, EMBED: embed, EMBED_INDEX: new EmbeddingIndex(), PORT: port, LISTEN_ADDRESS: listenAddress, DB: db, FILES: new Files(dir), HUB: new Hub(), ACCESS_KEY_HASH: value.ATTO_ACCESS_KEY_HASH, ORIGIN: url.origin };
}
