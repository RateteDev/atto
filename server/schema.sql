CREATE TABLE participants (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('owner', 'agent')),
  name TEXT NOT NULL,
  icon_sha256 TEXT,
  icon_mime TEXT,
  time_zone TEXT,
  preferences TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX participants_name ON participants(lower(name));
INSERT INTO participants (id, kind, name, created_at) VALUES ('owner', 'owner', '所有者', 0);

CREATE TABLE threads (
  id TEXT PRIMARY KEY,
  state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'archived')),
  tags TEXT NOT NULL DEFAULT '[]',
  title TEXT,
  icon TEXT,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  thread_id TEXT NOT NULL REFERENCES threads(id),
  seq INTEGER NOT NULL,
  author TEXT NOT NULL REFERENCES participants(id),
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (thread_id, seq)
);
CREATE INDEX posts_author ON posts(author, thread_id);

CREATE VIRTUAL TABLE posts_fts USING fts5(body, content='posts', content_rowid='id', tokenize='trigram');
CREATE TRIGGER posts_fts_insert AFTER INSERT ON posts BEGIN
  INSERT INTO posts_fts(rowid, body) VALUES (new.id, new.body);
END;
CREATE TRIGGER posts_fts_update AFTER UPDATE OF body ON posts BEGIN
  INSERT INTO posts_fts(posts_fts, rowid, body) VALUES ('delete', old.id, old.body);
  INSERT INTO posts_fts(rowid, body) VALUES (new.id, new.body);
END;
CREATE TRIGGER posts_fts_delete AFTER DELETE ON posts BEGIN
  INSERT INTO posts_fts(posts_fts, rowid, body) VALUES ('delete', old.id, old.body);
END;

CREATE TABLE post_reads (
  post_id INTEGER NOT NULL REFERENCES posts(id),
  participant TEXT NOT NULL REFERENCES participants(id),
  read_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, participant)
);

CREATE TABLE prepared_posts (
  post_id INTEGER PRIMARY KEY REFERENCES posts(id),
  prepared TEXT,
  attempted_at INTEGER NOT NULL
);

CREATE TABLE post_embeddings (
  post_id INTEGER PRIMARY KEY REFERENCES posts(id),
  model TEXT NOT NULL,
  dim INTEGER NOT NULL,
  vec BLOB NOT NULL,
  embedded_at INTEGER NOT NULL
);

CREATE TABLE attachments (
  id TEXT PRIMARY KEY,
  uploader TEXT NOT NULL REFERENCES participants(id),
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE api_keys (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL
);

CREATE TABLE waits (
  token_hash TEXT PRIMARY KEY,
  api_key_id TEXT NOT NULL REFERENCES api_keys(id) ON DELETE CASCADE,
  participant_id TEXT NOT NULL REFERENCES participants(id),
  thread_id TEXT,
  used_at INTEGER NOT NULL
);

CREATE TABLE devices (
  token TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);

CREATE TABLE thread_seen (
  thread_id TEXT PRIMARY KEY REFERENCES threads(id),
  seq INTEGER NOT NULL
);
