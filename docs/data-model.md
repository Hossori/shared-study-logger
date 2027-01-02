# データモデル

D1（SQLite互換）のスキーマ定義。マイグレーションの正本は [`migrations/`](../migrations/)（初期は
[`0001_init.sql`](../migrations/0001_init.sql)、以降の変更は番号付きマイグレーションを追加）。

## ER図

```mermaid
erDiagram
  users ||--o{ group_members : belongs_to
  groups ||--o{ group_members : has
  groups ||--o{ study_records : contains
  users ||--o{ study_records : authors
  users ||--o{ record_reactions : reacts
  study_records ||--o{ record_reactions : has
  users ||--o{ push_subscriptions : registers
  users ||--o{ app_notifications : creates
  users ||--o{ daily_input_topics : owns
  users ||--o{ daily_inputs : owns
  daily_input_topics ||--o{ daily_inputs : generates
  daily_input_topics ||--o{ daily_input_generation_locks : locks

  users {
    string id PK
    string email UK
    string password_hash
    string password_salt
    int password_iterations "default 100000"
    string display_name
    string bio "NULL可"
    string avatar_key "NULL可=デフォルト"
    string role "ADMIN or USER, default USER"
    string time_input_mode "default or analog_clock, default default"
    int session_version "default 0"
    string created_at
  }
  groups {
    string id PK
    string name
    string created_at
  }
  group_members {
    string group_id FK
    string user_id FK
    string joined_at
  }
  study_records {
    string id PK
    string group_id FK
    string user_id FK
    string study_datetime "NOT NULL"
    string title
    int duration_minutes "NULL可・1〜1439分"
    string memo
    string created_at
    string updated_at
  }
  record_reactions {
    string id PK
    string record_id FK
    string user_id FK
    string stamp "thumbs_up/smile/laugh/astonished/cry/muscle"
    string created_at
  }
  push_subscriptions {
    string id PK
    string user_id FK
    string endpoint UK
    string p256dh
    string auth_key
    string user_agent
    string created_at
  }
  app_notifications {
    string id PK
    string title
    string body
    int enabled "0 or 1"
    string created_by FK "NULL可"
    string created_at
    string updated_at
  }
  daily_input_topics {
    string id PK
    string user_id FK
    string title
    string content
    int enabled "0 or 1, default 1"
    int generation_needs_retry "0 or 1, default 0"
    string created_at
    string updated_at
  }
  daily_inputs {
    string id PK
    string user_id FK
    string topic_id FK "NULL可。ON DELETE SET NULL"
    string title
    string body
    string status "unread / read / archived / saved"
    string read_at "NULL可"
    string saved_at "NULL可"
    string archived_at "NULL可"
    int topic_detail_visible "1=トピック詳細に出す。保存済みの日次非表示は 0"
    string created_at
  }
  daily_input_generation_locks {
    string topic_id PK,FK
    string jst_date PK "Asia/Tokyo の YYYY-MM-DD"
    string created_at
  }
```

## 補足

- `users.email`・`push_subscriptions.endpoint` は UNIQUE 制約あり。`study_records.memo`・
  `study_records.duration_minutes`・`push_subscriptions.user_agent`・`users.bio`・
  `users.avatar_key` は NULL 許可。`study_records.study_datetime` は NOT NULL（リクエスト未指定時は
  `created_at` と同じ時刻を保存）。`duration_minutes` は NULL 可・1〜1439（最大 23 時間 59 分）。
  終了の有無は `duration_minutes` のみで表す。
  `users.time_input_mode` は学習日時ダイアログの時刻 UI（`default` / `analog_clock`、DEFAULT `default`）。API では `default` / `analogClock`。
- `users.avatar_key` はプリセット画像のキー（例: `avoidy` / `lavender`）。許可リストは
  `shared/avatars.ts` の `AVATAR_KEYS`。`NULL` はクライアントで Lucide アイコン（デフォルト表示）。
- `users.role` は `ADMIN` または `USER`（CHECK 制約）。既存行・列省略時のデフォルトは `USER`。
  アプリからのロール変更 API は無い。管理者にする例:
  `UPDATE users SET role = 'ADMIN' WHERE email = 'admin@example.com';`
- ユーザーとグループの作成、グループへの所属追加/削除は ADMIN API
  （`/api/admin/users`・`/api/admin/groups`）から行える。公開の自己登録は無い。
  ユーザー削除・グループ削除の API は無い。
- `app_notifications` は管理者が作成するアプリ内通知。`enabled = 1` のものだけ
  `GET /api/notifications` で全ユーザーに返す。CRUD は ADMIN のみ。
  本文に `[表示名](https://example.com)` を埋め込むとユーザー画面でリンクになる（`[]` が空なら URL をそのまま表示。http/https のみ）。
- セッションは D1 ではなく **Cloudflare Workers KV**（`SESSIONS` バインディング）に保存する（`session:{token}` → `{ userId, expiresAt, sessionVersion }`）。`sessionVersion` は `users.session_version` と一致しないと無効。
- インデックス: `group_members(user_id)`、`study_records(group_id, datetime(study_datetime, '+' || COALESCE(duration_minutes, 0) || ' minutes') DESC, id DESC)`（`idx_study_records_group_sort`。終了時刻でのカーソルページネーション用）、`study_records(user_id)`、`record_reactions(record_id)`、`push_subscriptions(user_id)`、`app_notifications(enabled, created_at DESC)`、`daily_input_topics(user_id, enabled)`、`daily_inputs(user_id, status, created_at DESC)`、`daily_inputs(topic_id, status)`、`daily_inputs(status, archived_at)`。
- `daily_input_topics` / `daily_inputs` / `daily_input_generation_locks` はログインユーザー本人向けデイリーインプット。画面の削除は `daily_input_topics.enabled = 0`。`generation_needs_retry` は生成または enqueue の失敗を表し、再試行 UI の根拠。`daily_inputs.topic_id` は将来の物理削除に備え `ON DELETE SET NULL`。生成物の `title` / `body` には `length() <= 2000` / `<= 20000` の CHECK あり。`topic_detail_visible` は保存済みをトピック詳細に出すか（日次処理の先頭で 0）。無効化時は `status != 'saved'` を削除しアーカイブ済み既読も含む。契約は [features/daily-input.md](features/daily-input.md)。
- `record_reactions` は学習記録へのスタンプ。同一ユーザーが同一記録に複数種類つけられる。同一ユーザー×同一スタンプは UNIQUE。記録削除時は CASCADE で消える。安定キーと表示絵文字の対応は `shared/schemas.ts` の `REACTION_STAMP_EMOJI`。
- スキーマを変更する場合は `migrations/` に新しい番号のマイグレーションファイルを追加すること。適用済みの migration はすべて不変とし、変更したい場合も新しい番号の migration を追加する（既存の `0001_init.sql` は本番適用済みの可能性があるため直接編集しない）。
  新規 SQL を書くときの手順（CI の静的検査より先にここを満たす）:
  1. CHECK や列追加は `ALTER TABLE` で足りるなら rebuild しない（`0008_optional_duration_minutes.sql` 型）。
  2. 親テーブルを `DROP` して作り直す必要があるときだけ、CASCADE 子を先に退避する。**Detach**（子を `ON DELETE CASCADE` なしで作り直し + 行コピー）→ 親 rebuild → **Reattach**（CASCADE 復帰）。
  3. リモート D1 では migration が暗黙トランザクションのため `PRAGMA foreign_keys=OFF` は無効。`defer_foreign_keys=ON` も `ON DELETE CASCADE` を止めない。`study_records` をそのまま `DROP` すると `record_reactions` が空になる。
  4. 書き終わった SQL の取りこぼしを `pnpm run check:d1-migrations` が見る。手順の代わりではない。
  - `0004_user_profile.sql`: `users` に `bio` / `avatar_key` を追加。
  - `0005_user_roles.sql`: `users` に `role`（`ADMIN` / `USER`、DEFAULT `USER`）を追加。
  - `0006_app_notifications.sql`: `app_notifications`（アプリ内通知）を追加。
  - `0007_record_reactions.sql`: `record_reactions`（学習記録のリアクションスタンプ）を追加。
  - `0008_optional_duration_minutes.sql`: `study_records.duration_minutes`（任意の学習時間・分）を再追加。
  - `0009_duration_minutes_five_minute_step.sql`: `duration_minutes` の CHECK を 5 分刻み（5〜720）に更新。
  - `0010_study_datetime_nullable.sql`: `study_datetime` を NULL 許可にし、ソート用インデックスを `COALESCE(study_datetime, created_at)` 基準に再作成。
  - `0011_duration_minutes_max_23h55m.sql`: `duration_minutes` の上限を 23 時間 55 分（1435）に更新。
  - `0012_started_at_pair.sql`: `study_datetime` を `started_at` に改名し、`started_at` と `duration_minutes` のペア制約（両方 NULL または両方セット）を追加。開始のみの既存行は両方 NULL に正規化。
  - `0013_study_datetime_required.sql`: `started_at` を `study_datetime` に戻し NOT NULL 化。ペア CHECK を削除。`record_reactions` は Detach / Reattach。既存行は `COALESCE(started_at, created_at)` で移行。
  - `0014_study_record_end_sort.sql`: `idx_study_records_group_sort` を終了時刻（`study_datetime` + `duration_minutes`）基準に差し替え。
  - `0015_user_time_input_mode.sql`: `users.time_input_mode`（`default` / `analog_clock`）を追加。
  - `0016_duration_minutes_any_minute.sql`: `duration_minutes` を 1〜1439 の任意分に変更（`study_records` rebuild + `record_reactions` Detach / Reattach）。
  - `0017_user_session_version.sql`: `users.session_version`（DEFAULT 0）を追加。
  - `0018_user_password_iterations.sql`: `users.password_iterations`（DEFAULT 100000）を追加。
  - `0019_daily_input.sql`: `daily_input_topics` / `daily_inputs` / `daily_input_generation_locks` を追加。
  - `0020_daily_input_topic_detail_visible.sql`: `daily_inputs.topic_detail_visible` を追加。
- 本番 D1 は SemVer タグ（`vX.Y.Z`）push 後の [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) の production release で、Time Travel の migration 前復旧ポイントを記録してから apply する。同じ job が migration 完了後に Worker をデプロイするため、Worker が新スキーマを先行して参照しない。`main` へのマージだけでは本番 D1 は更新されない。
- rename / drop / NOT NULL 化などの破壊的変更は、旧 Worker と共存できる追加変更（expand）と旧スキーマを削除する変更（contract）を別リリースに分ける。Worker のロールバックでは D1 スキーマは戻らないため、必要時は release summary の Time Travel bookmark を使う。
- **`0009`–`0012`:** リモート適用時に `record_reactions` を空にした既知事実。SQL は不変・再適用しない（本番適用済み・このパターンをコピー禁止）。
