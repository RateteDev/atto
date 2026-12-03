// SQLiteのファイルを開き、空なら定義を当てる。
import { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import { log } from "./log";

/** 書き込みが重なったときに、相手の書き込みを待つ長さ。 */
const BUSY_TIMEOUT_MS = 5000;

export function openDatabase(file: string): Database {
  const db = new Database(file, { create: true });
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
  return db;
}

export function applySchema(db: Database, file: string): void {
  if (db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'threads'").get()) return;
  db.transaction(() => db.exec(readFileSync(file, "utf8")))();
  log.info("schema applied");
}
