CREATE TABLE threads_next (
  id TEXT PRIMARY KEY,
  state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'archived')),
  tags TEXT NOT NULL DEFAULT '[]',
  title TEXT,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  icon TEXT
);

INSERT INTO threads_next (id, state, tags, title, created_by, created_at, updated_at, icon)
SELECT id, CASE state WHEN 'closed' THEN 'archived' ELSE state END, tags, title, created_by, created_at, updated_at, icon FROM threads;

DROP TABLE threads;
ALTER TABLE threads_next RENAME TO threads;
