-- Migration number: 0019 	 2026-12-29T00:00:00.000Z
-- ログインユーザー本人向けデイリーインプット（トピック / 生成物 / 日次生成ロック）

CREATE TABLE daily_input_topics (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  generation_needs_retry INTEGER NOT NULL DEFAULT 0 CHECK (generation_needs_retry IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_daily_input_topics_user_id_enabled
  ON daily_input_topics (user_id, enabled);

-- daily_inputs.title / body: CHECK は SQLite の length()（Unicode コードポイント数。画面の文字数とは一致しないことがある）。
-- INSERT 前にアプリは画面と同じ数え方で題名 200・本文 2000 文字まで末尾切り詰めする。
-- 1 画面の文字が length() では複数単位になりうる（旗タグ付きは 7、肌色付きキスなどは最大 10）。
-- アプリは 200 / 2000 文字まで切り詰めるため CHECK は 200×10 / 2000×10 = 2000 / 20000。

CREATE TABLE daily_inputs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  topic_id TEXT REFERENCES daily_input_topics (id) ON DELETE SET NULL,
  title TEXT NOT NULL CHECK (length(title) <= 2000),
  body TEXT NOT NULL CHECK (length(body) <= 20000),
  status TEXT NOT NULL CHECK (status IN ('unread', 'read', 'saved')),
  read_at TEXT,
  saved_at TEXT,
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_daily_inputs_user_id_status_created_at
  ON daily_inputs (user_id, status, created_at DESC);
CREATE INDEX idx_daily_inputs_topic_id_status
  ON daily_inputs (topic_id, status);
CREATE INDEX idx_daily_inputs_status_archived_at
  ON daily_inputs (status, archived_at);

CREATE TABLE daily_input_generation_locks (
  topic_id TEXT NOT NULL REFERENCES daily_input_topics (id) ON DELETE CASCADE,
  jst_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (topic_id, jst_date)
);