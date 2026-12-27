-- Migration number: 0018 	 2026-12-23T00:00:00.000Z
-- 既存ハッシュは 100,000 回。ログイン成功時に現行反復回数へ再ハッシュする。

ALTER TABLE users ADD COLUMN password_iterations INTEGER NOT NULL DEFAULT 100000;
