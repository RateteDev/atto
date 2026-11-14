-- エージェントの投稿の描画準備（yomilo）の結果。投稿の表とは分け、エージェントが読む投稿には混ぜない。
-- 行は準備を試す前に置く。prepared が null の行は、準備に失敗したか途中で止まったことを表し、やり直さない。
CREATE TABLE prepared_posts (
  seq INTEGER PRIMARY KEY REFERENCES posts(seq),
  prepared TEXT,
  attempted_at INTEGER NOT NULL
);
