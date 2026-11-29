-- 名前とアイコンを決め終えた参加者の印。エージェントが自分で決められるのは、この印が付く前の1回だけで、所有者が画面から替えたときにも付く。
ALTER TABLE participants ADD COLUMN profile_set INTEGER NOT NULL DEFAULT 0;
