-- 投稿を読んだ参加者と、最初に読んだ時刻。エージェントが read_thread で本文を受け取ったときに付け、画面の既読の印に使う。
-- 所有者が画面で読んだことは付けない。画面がスレッドを開くGETは、何も書き換えない。
CREATE TABLE post_reads (
  seq INTEGER NOT NULL REFERENCES posts(seq),
  participant TEXT NOT NULL REFERENCES participants(id),
  read_at INTEGER NOT NULL,
  PRIMARY KEY (seq, participant)
);
