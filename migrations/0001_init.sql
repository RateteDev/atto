-- 投稿の書き手。所有者は'owner'の1行で、エージェントはAPIキーを作った名前ごとに1行できる。
-- APIキーを外しても過去の投稿の名前とアイコンを出せるよう、行は残す。
-- icon はアイコンの版の印で、画像を替えるたびに変えて画面の読み込み直しを促す。画像の置き場は files.ts が決める。
CREATE TABLE participants (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('owner', 'agent')),
  name TEXT NOT NULL,
  icon TEXT,
  icon_mime TEXT,
  created_at INTEGER NOT NULL
);
INSERT INTO participants (id, kind, name, icon, icon_mime, created_at) VALUES ('owner', 'owner', '所有者', NULL, NULL, 0);

-- スレッド。開閉とタグを持つ。題は持たず、最初の投稿から画面が作る。
CREATE TABLE threads (
  id TEXT PRIMARY KEY,
  state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'closed')),
  tags TEXT NOT NULL DEFAULT '[]',
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- 投稿。seq は全スレッドを通した通し番号で、待つ側の「どこまで読んだか」の位置になる。
-- notice が1の投稿は、エージェントの側の仕組みからの1行の知らせである。
CREATE TABLE posts (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  thread_id TEXT NOT NULL REFERENCES threads(id),
  author TEXT NOT NULL REFERENCES participants(id),
  notice INTEGER NOT NULL DEFAULT 0,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX posts_thread ON posts(thread_id, seq);
CREATE INDEX posts_author ON posts(author, thread_id);

-- 本文の全文検索。3文字以上の語は trigram の索引で探す。
CREATE VIRTUAL TABLE posts_fts USING fts5(body, content='posts', content_rowid='seq', tokenize='trigram');
CREATE TRIGGER posts_fts_insert AFTER INSERT ON posts BEGIN
  INSERT INTO posts_fts(rowid, body) VALUES (new.seq, new.body);
END;
CREATE TRIGGER posts_fts_update AFTER UPDATE OF body ON posts BEGIN
  INSERT INTO posts_fts(posts_fts, rowid, body) VALUES ('delete', old.seq, old.body);
  INSERT INTO posts_fts(rowid, body) VALUES (new.seq, new.body);
END;

-- 参加者が投稿を読んだ記録。誰かが読んだ投稿は、書いた所有者も直せなくなる。
CREATE TABLE post_reads (
  seq INTEGER NOT NULL REFERENCES posts(seq),
  participant TEXT NOT NULL REFERENCES participants(id),
  read_at INTEGER NOT NULL,
  PRIMARY KEY (seq, participant)
);

-- 投稿ごとの描画準備。行があれば試した印で、prepared が NULL なら試して失敗した投稿である。
CREATE TABLE prepared_posts (
  seq INTEGER PRIMARY KEY REFERENCES posts(seq),
  prepared TEXT,
  attempted_at INTEGER NOT NULL
);

-- 添付。中身はファイルに置く。upload_token は一度だけ使える書き込みURLの印で、書き終えたら消す。
CREATE TABLE attachments (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES threads(id),
  uploader TEXT NOT NULL,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER,
  upload_token TEXT,
  created_at INTEGER NOT NULL
);

-- エージェントのAPIキー。所有者のアクセスキーはサーバーの環境変数にハッシュだけを置くので、ここには無い。
-- キーはハッシュだけを置き、行を消せばその場で取り消せる。
CREATE TABLE api_keys (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  participant_id TEXT NOT NULL REFERENCES participants(id),
  created_at INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL
);

-- 待つURLの印。印はそのAPIキーで呼ばれた場所を待つだけに使え、本文は読めず、書き込めない。キーを消すと印も消える。
CREATE TABLE waits (
  token_hash TEXT PRIMARY KEY,
  api_key_id TEXT NOT NULL REFERENCES api_keys(id) ON DELETE CASCADE,
  thread_id TEXT,
  after_seq INTEGER NOT NULL,
  used_at INTEGER NOT NULL
);
