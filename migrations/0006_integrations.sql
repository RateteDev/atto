-- 外の連携からの知らせを書き手として区別するため、参加者の種類に system を足す。
-- D1ではCHECKを後から変えられないので表を作り直す。投稿やログイン状態が参加者を指したまま入れ替えられるよう、外部キーの確かめを入れ替えの後まで延ばす。
PRAGMA defer_foreign_keys = true;
CREATE TABLE participants_next (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('owner', 'agent', 'system')),
  name TEXT NOT NULL,
  icon TEXT,
  created_at INTEGER NOT NULL
);
INSERT INTO participants_next (id, kind, name, icon, created_at) SELECT id, kind, name, icon, created_at FROM participants;
DROP TABLE participants;
ALTER TABLE participants_next RENAME TO participants;
PRAGMA defer_foreign_keys = false;

-- 外の連携。スレッドで起きたことを url へ知らせ、受け取り用のURLで届いた知らせを participant_id の書き手として投稿する。
-- 受け取り用のURLの秘密の部分はハッシュだけを置く。知らせは1回だけ送り、結果は最後の1件だけを残す。
-- 連携を消しても過去の知らせの書き手を出せるよう、参加者の行は残す。
CREATE TABLE integrations (
  id TEXT PRIMARY KEY,
  participant_id TEXT NOT NULL REFERENCES participants(id),
  url TEXT NOT NULL,
  hook_hash TEXT NOT NULL UNIQUE,
  last_result TEXT CHECK (last_result IN ('delivered', 'failed')),
  last_detail TEXT,
  last_sent_at INTEGER,
  created_at INTEGER NOT NULL
);
