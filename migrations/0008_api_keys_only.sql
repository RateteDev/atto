-- 認証を、所有者のパスキーとエージェントのAPIキーの2つにする。承認とコードでのログインと、外の連携をなくす。
-- 1行の知らせはAPIキーで投稿する形に変わるので、書き手の種類（system）ではなく、投稿そのものに知らせの印を持たせる。
ALTER TABLE posts ADD COLUMN notice INTEGER NOT NULL DEFAULT 0;
UPDATE posts SET notice = 1 WHERE author IN (SELECT id FROM participants WHERE kind = 'system');

-- D1ではCHECKを後から変えられないので表を作り直す。連携の書き手だった参加者は、過去の知らせの名前を出せるようエージェントとして残す。
PRAGMA defer_foreign_keys = true;

CREATE TABLE participants_next (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('owner', 'agent')),
  name TEXT NOT NULL,
  icon TEXT,
  created_at INTEGER NOT NULL
);
INSERT INTO participants_next (id, kind, name, icon, created_at)
  SELECT id, CASE kind WHEN 'system' THEN 'agent' ELSE kind END, name, icon, created_at FROM participants;
DROP TABLE participants;
ALTER TABLE participants_next RENAME TO participants;

-- ログイン状態。clientは所有者のパスキーでのログイン、api_keyはエージェントのAPIキー。
-- トークンはハッシュだけを置き、行を消せばその場で取り消せる。期限はclientだけが持つ。
CREATE TABLE sessions_next (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('client', 'api_key')),
  participant_id TEXT NOT NULL REFERENCES participants(id),
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL,
  expires_at INTEGER
);
INSERT INTO sessions_next SELECT * FROM sessions WHERE kind IN ('client', 'api_key');
DROP TABLE sessions;
ALTER TABLE sessions_next RENAME TO sessions;

PRAGMA defer_foreign_keys = false;

DROP TABLE login_requests;
DROP TABLE integrations;
