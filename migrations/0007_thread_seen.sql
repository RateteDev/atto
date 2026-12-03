CREATE TABLE thread_seen (
  thread_id TEXT PRIMARY KEY REFERENCES threads(id),
  seq INTEGER NOT NULL
);
