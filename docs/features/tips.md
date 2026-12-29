# Daily tips

ログインユーザー本人向けの学習 tips。有効な prompt ごとに、その日の未読を最大 3 件まで生成する。HTTP と Cron は Workers AI を直接呼ばず、`TIPS_QUEUE` に積む。設定と Queue 作成は [README.md](../../README.md)。HTTP の形は [api.md](../api.md)、テーブルは [data-model.md](../data-model.md)。

## 不変条件

- 対象はログイン中の本人だけ。他人の prompt / tip ID は 404
- 有効 prompt（`enabled = 1`）はユーザーあたり最大 3。画面の削除は無効化で、行は残す。再有効化 UI は無い
- 1 prompt あたり未読の目標は 3。足りない件数だけ生成する
- 「その日」とロックキーは `Asia/Tokyo` の `YYYY-MM-DD`
- ロックは生成成功時だけ INSERT。`(prompt_id, jst_date)` は UNIQUE
- 失敗フラグは持たない。再試行可能は `enabled` かつ未ロックかつ未読 3 未満（API の `canRetry`）
- 文字数は書記素クラスタ（`Intl.Segmenter`）。フォームと Worker は `shared/tips.ts` / `shared/grapheme.ts` を共有する
  - prompt 題名: 1〜40
  - prompt 本文: 1〜500（URL も数える）
  - 生成 tip 題名: 1〜40。URL を含めない
  - 生成 tip 本文: URL を除いて 1〜160。URL 込みの保存上限は 400
  - 生成 tip の URL は最大 2 件、`http` / `https` のみ
- URL 判定は `https?://` から空白または文末まで。末尾の `.,)、」` は URL に含めない
- 重複は同じ prompt の既存 tips（未読・期限内既読・保存済み）だけを見る。正規化は NFKC、trim、連続空白の圧縮、ASCII の小文字化。本文は URL を除いてから正規化する。題名一致または本文一致は捨てる。同一バッチ内の重複も捨てる
- 生成結果が上限超過・URL 不正・重複ならその件は捨てる。欠けた件数だけ保存し、ロックは立てない。同じ呼び出し内で AI を再実行しない
- 無効化時、未読と期限内の既読（未保存）は消す。保存済みは残し、`prompt_id` は維持する
- 保存解除は `status = read`、`saved_at = NULL`、`read_at = 解除時刻`。期限はそこから 7 日
- アーカイブ削除対象は `status = read` かつ `read_at` から 7 日超だけ
- 本文変更は既存未読を残し、次の生成から新本文を使う
- 既定モデルは `TIPS_MODEL=@cf/google/gemma-4-26b-a4b-it`。許可はこれと `@cf/zai-org/glm-4.7-flash`。未知の値では生成せず失敗扱いにする
- 両モデルとも `chat_template_kwargs.enable_thinking: false`。公式 JSON Mode には依存しない。本文から JSON を取り出し Zod で検証する。`reasoning_content` は保存しない
- `development`（`pnpm dev` / e2e）と `test` は Workers AI をバインドしない。ローカル起動と CI e2e は Cloudflare トークン不要。本番は `AI` を `dev: { remote: true }` でバインドする。Workers AI にローカル模擬は無く、remote 推論は実アカウントの Neurons を消費する
- preview は本番 Queue に繋がない。tips 用は preview 専用 Queue。Cron は付けない
- `CLIENT_API_VERSION` は上げない。既存 API を壊さない追加である

## 流れ

作成: `POST /api/tip-prompts` → prompt 保存 → `TIPS_QUEUE` へ enqueue。生成失敗でも作成は成功。enqueue 失敗も作成成功を取り消さない。

再試行: `POST /api/tip-prompts/:promptId/retry` → 再試行可能なときだけ enqueue。不可なら 409 `not_retryable`。

Cron（本番 `0 21 * * *`、06:00 JST）: `scheduled()` が期限切れ既読を削除したあと、対象 prompt を `TIPS_QUEUE.sendBatch` する。生成そのものは Queue 側。06:00 JST は Neurons リセット（09:00 JST）より前。枠切れならロックを立てず、画面の再試行で回復する。

Queue: メッセージは `{ promptId, userId, jstDate }`。処理は冪等。ロック済み、無効、未読 3 件なら ack して何もしない。`maxBatchSize` は 1。AI 呼び出し失敗は retry。JSON 不正や未知モデルは ack。必要件数がそろったら保存してロックし、そのユーザーへ Push を 1 通 enqueue する。未購読でも生成と画面表示は行う。Push enqueue 失敗は生成成功を取り消さない。

画面: `/tips` は prompt ごとに未読を全文表示する。`canRetry` のあいだは 2 秒間隔で再取得する。既読は `/tips/archive`、保存済みは `/tips/saved`、prompt の作成・編集・無効化は `/tips/prompts`。残り文字数は書記素で出す。

Push: title `今日の tips`、body は prompt 題名、`data.url = "/tips"`、tag `daily-tips:{promptId}:{jstDate}`。通知タップの遷移は [push.md](push.md)。

## 変更するとき

文字数・URL・重複の規則は `shared/tips.ts`。API なら `pnpm test:worker`、画面契約なら `pnpm test:e2e`。[testing.md](../testing.md)。実推論・Neurons・preview の作成確認は [manual-checklist.md](../manual-checklist.md)。

## 入口

- `src/worker/routes/tip-prompts.ts`
- `src/worker/routes/tips.ts`
- `src/worker/lib/tipsDb.ts`
- `src/worker/lib/tipsGeneration.ts`
- `src/worker/index.ts` の `queue()` / `scheduled()`
- `shared/tips.ts`
- `shared/grapheme.ts`
- `src/react-app/features/tips/`
- `cloudflare.config.ts`
- `migrations/0019_daily_tips.sql`
