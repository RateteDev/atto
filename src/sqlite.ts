// SQLiteのファイルを開き、マイグレーションを当てる。
import { Database } from "bun:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { log } from "./log";

/** 書き込みが重なったときに、相手の書き込みを待つ長さ。 */
const BUSY_TIMEOUT_MS = 5000;

export function openDatabase(file: string): Database {
  const db = new Database(file, { create: true });
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
  return db;
}

/**
 * ディレクトリの .sql を名前の順に当て、当てた分を migrations の表に記録する。1つのファイルは1つのトランザクションで当てる。
 * 表を作り直すマイグレーションのため、当てる間は外部キーの検査を止め、確定の前に参照が切れていないかを確かめる。
 */
export function migrate(db: Database, dir: string): void {
  db.exec("CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)");
  const applied = new Set(db.query<{ name: string }, []>("SELECT name FROM migrations").all().map((r) => r.name));
  for (const name of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    if (applied.has(name)) continue;
    const sql = readFileSync(join(dir, name), "utf8");
    db.exec("PRAGMA foreign_keys = OFF");
    try {
      db.transaction(() => {
        db.exec(sql);
        const broken = db.query("PRAGMA foreign_key_check").all();
        if (broken.length > 0) throw new Error(`migration ${name} leaves broken references: ${JSON.stringify(broken)}`);
        db.query("INSERT INTO migrations (name, applied_at) VALUES (?, ?)").run(name, Date.now());
      })();
    } finally {
      db.exec("PRAGMA foreign_keys = ON");
    }
    log.info({ migration: name }, "migration applied");
  }
}
