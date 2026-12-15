-- Migration number: 0015 	 2026-12-13T00:00:00.000Z
-- ユーザーごとの時刻の入力 UI（default / analog_clock）。

ALTER TABLE users ADD COLUMN time_input_mode TEXT NOT NULL DEFAULT 'default' CHECK (time_input_mode IN ('default', 'analog_clock'));
