-- Migration number: 0019 	 2026-12-29T00:00:00.000Z
-- ログインユーザー本人向け daily tips（prompt / 生成結果 / 日次生成ロック）

CREATE TABLE tip_prompts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  prompt TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_tip_prompts_user_id_enabled
  ON tip_prompts (user_id, enabled);

CREATE TABLE daily_tips (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  prompt_id TEXT REFERENCES tip_prompts (id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('unread', 'read', 'saved')),
  read_at TEXT,
  saved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_daily_tips_user_id_status_created_at
  ON daily_tips (user_id, status, created_at DESC);
CREATE INDEX idx_daily_tips_prompt_id_status
  ON daily_tips (prompt_id, status);
CREATE INDEX idx_daily_tips_status_read_at
  ON daily_tips (status, read_at);

CREATE TABLE tip_generation_locks (
  prompt_id TEXT NOT NULL REFERENCES tip_prompts (id) ON DELETE CASCADE,
  jst_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (prompt_id, jst_date)
);
