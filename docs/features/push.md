# Push 通知

記録投稿時、他メンバーへ Web Push（VAPID）。送信は Queue の `queue()`。

## 不変条件

- 購読はマイページの `PushSettingsCard` からのユーザー操作（iOS は standalone 必須）
- 1 人 1 メッセージ。410/404 なら購読行を削除
- 購読 `endpoint` は `https:` かつ許可ホストのみ（最大 2048 文字）。長さと https の正本は `openapi/api.yaml`（`PushSubscription`）。許可ホストは `src/worker/lib/pushEndpoint.ts`（FCM / Mozilla / Apple / Windows Push）。他人が所有する endpoint への再登録は 409 `endpoint_taken`。`DELETE` は過去登録分も解除できるよう制限しない（`PushUnsubscribeRequest`）
- 送信 `fetch` はリダイレクトを追わず 10 秒でタイムアウトする。3xx・タイムアウトは失敗扱いで Queue の再試行・DLQ に委ね、購読は削除しない
- VAPID 実装は `@pushforge/builder`（Web Crypto）

## 流れ

1. `Notification.requestPermission` → `pushManager.subscribe`
2. `POST /api/push/subscribe` で endpoint をキーに upsert（同一ユーザーの再登録のみ更新）
3. 投稿成功時に投稿者以外を enqueue
4. `queue()` が購読ごとに送信し `message.ack()`
5. SW が `showNotification`。`notificationclick` で既存タブへ `postMessage`（`shared/sw-messages.ts`）し、一覧を `resetQueries`

ログアウト時（`ProfileMenu`）はログアウト API の前に `unsubscribePushOnLogout` で DELETE + ブラウザ購読解除を試みる（上限約 5 秒、失敗してもログアウトは続行）。ログアウト API が失敗して再試行になった場合、購読は解除済みのまま（マイページで再度有効化）。401 失効時は Cookie が使えないためサーバー DELETE は行わず、ブラウザ側の購読だけ残る場合がある。

マウント時に既存の Push 購読があれば、マイページの `PushSettingsCard` やヘッダー通知まわりのマウント時に、ユーザー操作なしで `POST /api/push/subscribe` により再紐付けする。TanStack Query の `["push","resync",endpoint]`（`staleTime: Infinity`）により、同一 query キャッシュ（gcTime）内では重複 POST を抑える。`Notification.permission === "denied"` のときは再 POST せず UI は案内のみ（Switch 無効）。

`urlBase64ToUint8Array` と Push ペイロード正規化は `shared/web-push.ts` に集約し、フロント（`features/push/vapid.ts` 経由）と SW の両方から import する。

## Service Worker

- **`push`**: 受信 JSON は `normalizePushPayload` で title / body / data を正規化してから `showNotification` する。title が空文字・非文字列、または JSON がオブジェクトでない場合はデフォルト title に置き換える。
- **`pushsubscriptionchange`**: 新しい購読を取得したあと `POST /api/push/subscribe` する。`p256dh` / `auth` が欠けている場合はリクエストを送らず `console.error` する。送信後に応答が `ok` でなければ `console.error` する。

## 変更するとき

手動確認は [manual-checklist.md](../manual-checklist.md)。Worker テストは Queue `send` の mock まで。

## 入口

- `src/worker/lib/push.ts`
- `src/worker/routes/push.ts`
- `src/worker/index.ts` の `queue()`
- `public/sw.ts`
- `shared/web-push.ts`
- `src/react-app/features/push/PushSettingsCard.tsx`
