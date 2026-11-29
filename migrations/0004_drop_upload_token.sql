-- 一度だけ使える書き込みURLをなくしたので、その印の列も要らない。
ALTER TABLE attachments DROP COLUMN upload_token;
