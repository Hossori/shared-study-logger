-- Migration number: 0015 	 2026-12-12T00:00:00.000Z
-- users に学習日時ダイアログの時刻入力方式（scroll / analog）を追加。既存行は DEFAULT analog。

ALTER TABLE users ADD COLUMN study_time_input TEXT NOT NULL DEFAULT 'analog'
  CHECK (study_time_input IN ('scroll', 'analog'));