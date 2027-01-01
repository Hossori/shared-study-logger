# 認証・セッション

固定アカウント。管理者が `/admin/groups` または seed / SQL で登録する。Cookie `session`（HttpOnly, SameSite=Lax）。KV `SESSIONS` に TTL 30 日。セッションは `users.session_version` と照合する。

## 不変条件

- 公開の自己登録 API は無い。作成時 role は `USER`。ロール変更は D1 の `UPDATE`
- パスワードハッシュは `src/worker/lib/auth.ts` と `scripts/seed-users.mjs` で同一（PBKDF2-SHA256、100,000 回、32 byte 導出。既存行は `users.password_iterations` で検証する）
- 本番 Workers の Web Crypto と `node:crypto` は PBKDF2 を 100,000 回までしか実行しない。超えると `NotSupportedError` になる。ローカル実行と worker テストはこの上限を再現しない。反復回数を上げるときは、この上限を超えない実装が先に必要
- Cookie の `Secure` は `new URL(c.req.url).protocol === "https:"` で判定する（ローカル HTTP でもログインできる）
- アバターはプリセットのみ（`shared/avatars.ts`）。`null` は Lucide アイコン
- パスワード変更は `users.session_version` を進め、既存セッションを失効する。操作中の端末には新しい Cookie を発行する

## 流れ

`POST /api/auth/login` → Zod → D1 → PBKDF2 検証 → KV セッション → Set-Cookie。以降は `requireAuth` が `c.set("user")`。管理者 API は `requireAdmin` を重ねる。適用箇所の正は [api.md](../api.md)。

フロントは `useMeQuery`（`GET /api/auth/me`）。401 は `null`。ガードは [routing.md](routing.md)。

ログアウトは API 成功時と 401（サーバー側で既に未ログイン）のときだけ `setQueryData(me, null)` する。5xx・ネットワーク失敗では `me` を維持し、`ProfileMenu` が失敗ダイアログで再試行を促す（セッションがサーバーに残ったまま未ログイン表示になるのを避ける）。`me` が null になると `ProtectedRoute` が `/login` へ遷移したあと `resetSessionState` で me 以外の Query キャッシュと選択グループ（store + localStorage）を破棄する。Push 購読の解除はログアウト API の前に行うため、ログアウトに失敗した場合は購読が解除済みになりうる（マイページで再度有効化する）。別ユーザーでログインしたときは `onLoginMutationSuccess` が me 以外の query を先に消す。

401 の横断処理: `main.tsx` の QueryClient が query / mutation の `onError` で `handleSessionExpired` を呼ぶ。`requireAuth` 失効は `{ error: "unauthorized" }` などで me を null 化する。ログイン・パスワード変更の誤りは `{ error: "invalid_credentials" }` で、失効扱いにしない。

`GET /api/auth/me` が 5xx などで失敗したときは未ログイン扱いにせず、ガードのエラー画面から再試行する（[routing.md](routing.md)）。

プロフィール: `PATCH /api/auth/me`。時刻入力 UI（`default` / `analogClock`）: `PATCH /api/auth/preferences`（既定 `default`）。パスワード: `POST /api/auth/password`（現在のパスワード検証のうえ再ハッシュし、`session_version` を進めて他セッションを失効する）。

ヘッダのプロフィールメニューに「設定」（`/settings`）。学習日時ダイアログの時刻 UI は `timeInputMode` に従う。

## 変更するとき

エンドポイント追加は [api.md](../api.md)。スキーマは [zod-schemas](../../.agents/skills/zod-schemas/SKILL.md)。ゲートは [testing.md](../testing.md)。

## 入口

- `src/worker/routes/auth.ts`
- `src/worker/lib/auth.ts` / `session.ts`
- `src/worker/middleware/requireAuth.ts` / `requireAdmin.ts`
- `src/react-app/features/auth/api/useAuth.ts`
