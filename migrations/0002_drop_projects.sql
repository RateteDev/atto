-- 外から起こす役とリポジトリの一覧をやめたため、スレッドはどのリポジトリの話かを持たない。
DROP TABLE projects;
ALTER TABLE threads DROP COLUMN project;
