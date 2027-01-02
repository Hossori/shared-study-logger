-- Migration number: 0020 	 2026-01-02T00:00:00.000Z
-- 保存済みをトピック詳細に出し続けるか（日次処理で 0 にする）

ALTER TABLE daily_inputs
  ADD COLUMN topic_detail_visible INTEGER NOT NULL DEFAULT 1 CHECK (topic_detail_visible IN (0, 1));