-- 所有者のアプリが発言の通知を受け取るための、端末のFCMの登録トークン。
-- 所有者は1人なので、トークンだけを持つ。送って「登録が無効」と返った端末は、その場で消す。
CREATE TABLE devices (
  token TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);
