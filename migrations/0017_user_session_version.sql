-- Migration number: 0017 	 2026-12-23T00:00:00.000Z
-- パスワード変更時に既存セッションを無効化するための世代番号。

ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 0;
