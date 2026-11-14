-- スレッド。開閉と、どのプロジェクトの話かを持つ。題は持たず、最初の投稿から画面が作る。
CREATE TABLE threads (
  id TEXT PRIMARY KEY,
  project TEXT,
  state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'closed')),
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- 新しいスレッドで選べるプロジェクト。Workerは手元のリポジトリを見られないため、手元の道具が一覧を登録する。
CREATE TABLE projects (
  name TEXT PRIMARY KEY
);

-- 投稿の書き手。所有者は'owner'の1行で、エージェントはログインごとに1行できる。
-- ログインを外しても過去の投稿の名前とアイコンを出せるよう、行は残す。
CREATE TABLE participants (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('owner', 'agent')),
  name TEXT NOT NULL,
  icon TEXT,
  created_at INTEGER NOT NULL
);
INSERT INTO participants (id, kind, name, icon, created_at) VALUES ('owner', 'owner', '所有者', NULL, 0);

-- 所有者のパスキー。1つに限り、行があれば登録の入口を閉じる。失くしたときはこの表を空にして登録し直す。
CREATE TABLE passkeys (
  id TEXT PRIMARY KEY,
  public_key BLOB NOT NULL,
  counter INTEGER NOT NULL,
  transports TEXT,
  created_at INTEGER NOT NULL
);

-- パスキーの登録とログインで出した確かめの値。一度使うか5分で切れる。
CREATE TABLE challenges (
  id TEXT PRIMARY KEY,
  challenge TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

-- ログイン状態。clientは所有者のアプリ、browserは所有者として書き込む環境、agentとapi_keyはエージェントの環境。
-- トークンはハッシュだけを置き、行を消せばその場で取り消せる。期限はclientだけが持つ。
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('client', 'browser', 'agent', 'api_key')),
  participant_id TEXT NOT NULL REFERENCES participants(id),
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL,
  expires_at INTEGER
);

-- 環境のログイン要求。所有者がアプリで承認するとコードを出し、環境がそのコードを入れるとログイン状態を渡す。
CREATE TABLE login_requests (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('browser', 'agent')),
  name TEXT NOT NULL,
  code_hash TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

-- 投稿。通し番号（seq）が出来事のカーソルになる。後から変えない。authorは参加者のIDである。
CREATE TABLE posts (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  thread_id TEXT NOT NULL REFERENCES threads(id),
  author TEXT NOT NULL REFERENCES participants(id),
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX posts_thread ON posts(thread_id, seq);
CREATE INDEX posts_author ON posts(author, thread_id);

-- 添付。中身はR2に置き、本文から attachment:ID で参照する。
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

-- MCP Tasksで返した待ち。tasks/get が来るたびに、after_seq より後の投稿があるかを確かめる。
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  participant TEXT NOT NULL,
  after_seq INTEGER NOT NULL,
  thread_id TEXT,
  status TEXT NOT NULL,
  result TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- 日本語は空白で語が分かれないため、3文字ずつに区切る trigram で索引する。
CREATE VIRTUAL TABLE posts_fts USING fts5(body, content='posts', content_rowid='seq', tokenize='trigram');
CREATE TRIGGER posts_fts_insert AFTER INSERT ON posts BEGIN
  INSERT INTO posts_fts(rowid, body) VALUES (new.seq, new.body);
END;
