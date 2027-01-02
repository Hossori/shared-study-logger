# API エンドポイント一覧

エンドポイント一覧の説明は本ファイル、HTTP の形の正本は [openapi/api.yaml](../openapi/api.yaml)、実行時スキーマは Orval 生成 Zod（[shared/generated/api.zod.ts](../shared/generated/api.zod.ts)）。trim・横断制約・クエリ正規化など OAS に載せない差分は [shared/schemas.ts](../shared/schemas.ts)。概要・機能索引は [architecture.md](architecture.md) を参照。

| メソッド | パス | 認証 | 概要 |
| --- | --- | --- | --- |
| GET | `/api/` | 不要 | ヘルス（`{ name: "Cloudflare" }`。セッションは不要。`X-Client-Api-Version` は必要） |
| POST | `/api/auth/login` | 不要 | ログイン（email/password検証、セッションCookie発行） |
| POST | `/api/auth/logout` | 必要 | ログアウト（KVセッション削除、Cookieクリア） |
| GET | `/api/auth/me` | 必要 | ログイン中ユーザー情報取得（`bio` / `avatarKey` / `role` / `timeInputMode` 含む） |
| PATCH | `/api/auth/me` | 必要 | プロフィール更新（`displayName` / `bio` / `avatarKey`） |
| PATCH | `/api/auth/preferences` | 必要 | ユーザー設定更新（`timeInputMode`: `default` \| `analogClock`） |
| POST | `/api/auth/password` | 必要 | パスワード変更（現在のパスワード検証 + PBKDF2再ハッシュ。成功時は他セッションを失効し、操作中端末へ新しい Cookie を発行） |
| GET | `/api/users/:userId` | 必要 | 公開プロフィール取得（`displayName` / `bio` / `avatarKey`。email なし） |
| GET | `/api/groups` | 必要 | 自分が所属するグループ一覧 |
| GET | `/api/groups/:groupId/members` | 必要+所属チェック | 所属メンバーの公開情報（`id` / `displayName` / `avatarKey` のみ） |
| GET | `/api/groups/:groupId/records` | 必要+所属チェック | 記録一覧（カーソルページネーション、新しい順。任意 `userIds` 繰り返し、最大 50、空は未指定。`durationMinutes` は未設定なら `null`） |
| POST | `/api/groups/:groupId/records` | 必要+所属チェック | 記録投稿（成功時に他メンバーへPush enqueue。`durationMinutes` は任意） |
| PATCH | `/api/groups/:groupId/records/:recordId` | 必要+所属+投稿者チェック | 自分の記録の編集（`durationMinutes` 省略時は既存値を維持、`null` で未設定に戻す） |
| DELETE | `/api/groups/:groupId/records/:recordId` | 必要+所属+投稿者チェック | 自分の記録の削除 |
| POST | `/api/groups/:groupId/records/:recordId/reactions` | 必要+所属チェック | スタンプ付与（`{ stamp }`。重複は 409 `already_reacted`） |
| DELETE | `/api/groups/:groupId/records/:recordId/reactions/:stamp` | 必要+所属チェック | 自分のスタンプ取消（該当行が無ければ 404） |
| GET | `/api/groups/:groupId/records/:recordId/reactions` | 必要+所属チェック | スタンプごとのユーザー一覧（`created_at, id` 昇順） |
| GET | `/api/push/vapid-public-key` | 不要 | Push購読用のVAPID公開鍵取得 |
| POST | `/api/push/subscribe` | 必要 | Push購読情報の登録（upsert）。`endpoint` は許可した Push Service の https のみ。他人所有の endpoint は 409 `endpoint_taken` |
| DELETE | `/api/push/subscribe` | 必要 | Push購読の解除 |
| GET | `/api/notifications` | 必要 | 有効なアプリ内通知一覧（全ユーザー。本文の `[label](https://...)` はクライアントでリンク化） |
| GET | `/api/daily-input/topics` | 必要 | 有効トピック一覧（`currentCount` は詳細セット件数、`lockedToday` / `canRetry` / `generationInProgress`） |
| GET | `/api/daily-input/topics/:topicId` | 必要 | 自分のトピック（無効化済みを含む。`enabled`・`canRetry`・`generationInProgress`）。他人は 404 |
| POST | `/api/daily-input/topics` | 必要 | トピック作成。生成は Queue。有効件数上限は 409 `topic_limit_reached` |
| PATCH | `/api/daily-input/topics/:topicId` | 必要 | 自分の有効トピックのトピック名・内容更新。他人・無効は 404 |
| DELETE | `/api/daily-input/topics/:topicId` | 必要 | 無効化。未読、未アーカイブ既読、期限内のアーカイブ済み既読を削除し、保存済みは残す |
| POST | `/api/daily-input/topics/:topicId/retry` | 必要 | `generation_needs_retry` があり生成中でないときだけ Queue に積む。生成中は 409 `generation_in_progress`。不可は 409 `not_retryable`。enqueue 失敗は 503 |
| GET | `/api/daily-input/topics/:topicId/inputs` | 必要 | トピック詳細セット（未読・既読・詳細に残る保存済み） |
| GET | `/api/daily-inputs` | 必要 | 自分の生成物一覧。必須 `status=unread\|read\|archived\|saved`、任意 `topicId` |
| POST | `/api/daily-inputs/:inputId/read` | 必要 | 未読を既読にする。詳細に残す。状態不正は 409 `invalid_status` |
| POST | `/api/daily-inputs/:inputId/save` | 必要 | 未読または既読を保存する。既に保存済みなら 409 `invalid_status` |
| POST | `/api/daily-inputs/:inputId/unsave` | 必要 | 保存解除。詳細に残る保存済みは既読で詳細へ、それ以外はアーカイブへ |
| GET | `/api/admin/users` | 必要+ADMIN | 全ユーザー一覧（email 含む） |
| POST | `/api/admin/users` | 必要+ADMIN | ユーザー作成（`{ email, password, displayName }`。role は USER 固定） |
| GET | `/api/admin/groups` | 必要+ADMIN | 全グループ一覧（所属不問。各グループに `members` を含む） |
| POST | `/api/admin/groups` | 必要+ADMIN | グループ作成（`{ name }`） |
| POST | `/api/admin/groups/:groupId/members` | 必要+ADMIN | グループへユーザーを所属追加（`{ userId }`） |
| DELETE | `/api/admin/groups/:groupId/members/:userId` | 必要+ADMIN | グループからユーザーの所属を削除 |
| GET | `/api/admin/notifications` | 必要+ADMIN | アプリ内通知の全件一覧 |
| POST | `/api/admin/notifications` | 必要+ADMIN | アプリ内通知の作成（`{ title, body, enabled? }`。リンクは本文の `[label](https://...)`。http/https のみクライアントでリンク化） |
| PATCH | `/api/admin/notifications/:id` | 必要+ADMIN | 有効/無効の切替（`{ enabled }`） |
| DELETE | `/api/admin/notifications/:id` | 必要+ADMIN | アプリ内通知の削除 |

## requireAuth の適用箇所

認証必須の適用箇所: `src/worker/index.ts` で `/api/groups/*` 全体と `/api/daily-input/topics`・`/api/daily-input/topics/*`・`/api/daily-inputs`・`/api/daily-inputs/*` に `requireAuth` を一括適用し、
`/api/auth/logout`・`/me`・`PATCH /me`・`PATCH /preferences`・`POST /password`、`/api/users/:userId`、
`/api/push/subscribe`、`/api/notifications`、`/api/admin/users`、`/api/admin/groups`、
`/api/admin/notifications` は各ルートファイル内で
個別に `requireAuth` を適用している。
`POST /api/auth/login` と `GET /api/auth/me` の `user` には `role`（`ADMIN` | `USER`）が含まれる。
管理者専用 API（`/api/admin/users`・`/api/admin/groups`・`/api/admin/notifications`）は
`requireAuth` の後に `requireAdmin`（`src/worker/middleware/requireAdmin.ts`）を重ねる。USER は 403 `{ error: "forbidden" }`。
`POST /api/admin/users` の email 重複は 409 `{ error: "email_taken" }`。既にメンバーなら 409 `{ error: "already_member" }`。
所属削除でメンバーでない場合は 404 `{ error: "not_member" }`。グループ/ユーザー不存在は 404 `{ error: "not_found" }`。
新しいエンドポイントを追加する際はどちらの方式にするか `index.ts` を確認すること。

成功ボディは `shared/schemas.ts` のレスポンススキーマと一致する。`createdAt` / `updatedAt` / `studyDatetime` は ISO 8601（`toISOString()`）。成功 JSON の検証方針は [design-decisions.md](design-decisions.md) の Orval 節を参照。

## デイリーインプット API

生成専用の公開 API は無い。作成・再試行は Queue に積むところまで。他人の ID は 404。トピック名・内容の OAS `maxLength` はコードポイント上限。画面の文字数上限（トピック名 40、内容 500）は `shared/schemas.ts` の overlay。文字数・生成の契約は [features/daily-input.md](features/daily-input.md)。

## クライアントAPI版

ブラウザアプリとService Workerは、全APIリクエストに
`X-Client-Api-Version` を付与する。値の正本は
`shared/client-api-version.ts` の `CLIENT_API_VERSION` である。
OAS の `info.version` とヘッダの `pattern` は、この定数と
`CLIENT_API_VERSION_PATTERN_SOURCE` に揃える。`pnpm openapi:check` がずれを失敗にする。

API互換性を壊すリリースでは、同ファイルの
`MIN_SUPPORTED_CLIENT_API_VERSION` を現行クライアント版まで引き上げる。値が最小版未満、
欠落、または不正なリクエストは、認証・ルートハンドラより前に次を返し、DBなどの副作用を
実行しない。

```json
{
  "error": "client_update_required",
  "minimumClientApiVersion": "<minimum-supported-client-api-version>"
}
```

ステータスは `426 Upgrade Required`、レスポンスは `Cache-Control: no-store` とする。
ブリッジリリースでは最小版を `null` にして版検証を無効化し、更新UIを配布してから強制する。

## 学習記録 API（`studyDatetime` / `durationMinutes`）

`GET` レスポンスの `studyDatetime` は常に ISO 8601 文字列（NOT NULL）。
`POST` / `PATCH` リクエストの `studyDatetime` は ISO 8601 または `null`（未指定・クリア）。
未指定作成時およびクリア更新時はサーバが `created_at` と同じ時刻を `study_datetime` に保存する。
`durationMinutes` は 1〜1439（最大 23 時間 59 分）の任意の整数分、または `null`（終了時間なし）。

**検証（POST / PATCH 共通）**

- `studyDatetime` あり・`durationMinutes` `null` または省略 … 許可（時点としての学習日時）
- 両方 `null` … 許可（サーバが `created_at` を `study_datetime` に入れる）
- `studyDatetime` `null` かつ `durationMinutes` が明示的に非 `null` … 400（`study_time_pair_required`）

**一覧ソート・カーソル（`GET /api/groups/:groupId/records`）**

- 並び順: 終了時刻の降順、同値なら `id` の降順。終了時刻は `datetime(study_datetime, '+' || COALESCE(duration_minutes, 0) || ' minutes')`（`duration_minutes` が NULL の行は 0 分加算＝開始時刻が終了時刻）
- 任意クエリ `userIds`（繰り返し `userIds=a&userIds=b`、最大 50、空配列 / 空文字は未指定）を指定すると `sr.user_id IN (...)` で絞り込む。カーソル条件は同じ（フィルタ後の集合に対してページネーション）
- カーソル: base64 エンコードの `sortKey|id`（2 要素）。`sortKey` は一覧 SQL が返した終了時刻文字列（UTC の `YYYY-MM-DD HH:MM:SS`。ミリ秒なし）
