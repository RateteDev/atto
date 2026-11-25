-- 待ち方を、MCPの道具の中で待つ形から、道具が返すコマンドをシェルで動かす形に変える。MCP Tasks の待ちはなくす。
DROP TABLE tasks;

-- 待つコマンドのURLに入れる印。APIキーの代わりに、その待ちにだけ使える。印はハッシュだけを置く。
-- after_seq は知らせ終えた位置で、同じコマンドを動かし直すと続きから待つ。発行したAPIキーを取り消すと使えなくなる。
CREATE TABLE waits (
  token_hash TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  thread_id TEXT,
  after_seq INTEGER NOT NULL,
  used_at INTEGER NOT NULL
);
