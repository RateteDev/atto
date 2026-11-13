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

-- 投稿。通し番号（seq）が出来事のカーソルになる。後から変えない。
CREATE TABLE posts (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  thread_id TEXT NOT NULL REFERENCES threads(id),
  author TEXT NOT NULL,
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
