-- 所有者が読まれる前の投稿を直せるようにしたため、本文を書き換えたときに全文検索の索引も直す。
-- posts_fts は posts を指す外部の内容の索引なので、古い本文を渡して取り除いてから、新しい本文を入れる。
CREATE TRIGGER posts_fts_update AFTER UPDATE OF body ON posts BEGIN
  INSERT INTO posts_fts(posts_fts, rowid, body) VALUES ('delete', old.seq, old.body);
  INSERT INTO posts_fts(rowid, body) VALUES (new.seq, new.body);
END;
