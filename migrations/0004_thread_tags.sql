-- スレッドのタグ。JSONの文字列の配列で持つ。絞り込みは画面が一覧を受け取ってから行うので、索引の表には分けない。
-- 「github:owner/repo」のように頭に種類を書いたタグは、画面が種類をアイコンに替えて見せる。
ALTER TABLE threads ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';
