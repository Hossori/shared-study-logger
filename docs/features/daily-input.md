# デイリーインプット

ログインユーザー本人向けの学習インプット。有効なトピックごとに、現行セット（未読と未アーカイブの既読）を最大 3 件まで維持する。不足分の生成は HTTP と Cron が Workers AI を直接呼ばず、`DAILY_INPUT_QUEUE` に積む。設定と Queue 作成は [README.md](../../README.md)。HTTP の形は [api.md](../api.md)、テーブルは [data-model.md](../data-model.md)。

## 不変条件

- 対象はログイン中の本人だけ。他人の `topicId` / `inputId` は 404
- 有効トピック（`enabled = 1`）はユーザーあたり最大 3。画面の削除は無効化で、行は残す。再有効化 UI は無い
- 1 トピックあたりの現行セット目標は 3（`unread` と `archived_at IS NULL` の `read`）。足りない件数だけ生成する
- 「その日」とロックキーは `Asia/Tokyo` の `YYYY-MM-DD`
- ロックは生成成功時だけ INSERT。`(topic_id, jst_date)` は UNIQUE
- 失敗フラグは持たない。再試行可能は `enabled` かつ未ロックかつ現行セットが 3 未満（API の `canRetry`）
- 文字数は書記素クラスタ（`Intl.Segmenter`）。フォームと Worker は `shared/daily-input.ts` / `shared/grapheme.ts` を共有する
  - トピック名: 1〜40
  - トピック内容: 1〜500（URL も数える）
  - 生成物の題名: 1〜40。URL を含めない
  - 生成物の本文: URL を除いて 1〜160。URL 込みの保存上限は 400
  - 生成物の URL は最大 2 件、`http` / `https` のみ
- URL 判定は `https?://` から空白または文末まで。末尾の `.,)、」` は URL に含めない
- 重複は同じ `topic_id` の既存生成物（未読・未アーカイブ既読・保存済み）だけを見る。正規化は NFKC、trim、連続空白の圧縮、ASCII の小文字化。本文は URL を除いてから正規化する。題名一致または本文一致は捨てる。同一バッチ内の重複も捨てる
- 生成結果が上限超過・URL 不正・重複ならその件は捨てる。欠けた件数だけ保存し、ロックは立てない。同じ呼び出し内で AI を再実行しない
- 無効化時、未読と未アーカイブの既読（未保存）は消す。保存済みは残し、`topic_id` は維持する
- 既読（`POST .../read`）は `status = read` と `read_at` を立てる。7 日カウントの起点は `archived_at`（既読直後は詳細に残し、アーカイブ一覧には出さない）
- 生成成功で 1 件以上保存できたとき、当該トピックの未アーカイブ `read` に `archived_at` を入れ、アーカイブ一覧に出す。生成失敗や 0 件保存では移さない
- 保存解除は `status = read`、`saved_at = NULL`、`archived_at = 解除時刻`。アーカイブ削除の起点はそこから 7 日
- アーカイブ削除対象は `status = read` かつ `archived_at` から 7 日超だけ。未アーカイブの既読は削除しない
- 本文変更は既存の生成物を残し、次の生成から新しいトピック内容を使う
- 既定モデルは `DAILY_INPUT_MODEL=@cf/google/gemma-4-26b-a4b-it`。許可はこれと `@cf/zai-org/glm-4.7-flash`。未知の値では生成せず失敗扱いにする
- 両モデルとも `chat_template_kwargs.enable_thinking: false`。公式 JSON Mode には依存しない。本文から JSON を取り出し Zod で検証する。`reasoning_content` は保存しない。モデル出力のトップレベルキーは `inputs`（`{ "inputs": [ { "title", "body" } ] }`）
- `development`（`pnpm dev` / e2e）と `test` は Workers AI をバインドしない。ローカル起動と CI e2e は Cloudflare トークン不要。本番は `AI` を `dev: { remote: true }` でバインドする。Workers AI にローカル模擬は無く、remote 推論は実アカウントの Neurons を消費する
- preview は本番 Queue に繋がない。デイリーインプット用は preview 専用 Queue。Cron は付けない
- `CLIENT_API_VERSION` は上げない。既存 API を壊さない追加である

## 流れ

作成: `POST /api/daily-input/topics` → トピック保存 → `DAILY_INPUT_QUEUE` へ enqueue。生成失敗でも作成は成功。enqueue 失敗も作成成功を取り消さない。

再試行: `POST /api/daily-input/topics/:topicId/retry` → 再試行可能なときだけ enqueue。不可なら 409 `not_retryable`。

Cron（本番 `0 21 * * *`、06:00 JST）: `scheduled()` が `archived_at` 起点で期限切れ既読を削除したあと、対象トピックを `DAILY_INPUT_QUEUE.sendBatch` する。生成そのものは Queue 側。06:00 JST は Neurons リセット（09:00 JST）より前。枠切れならロックを立てず、画面の再試行で回復する。

Queue: メッセージは `{ topicId, userId, jstDate }`。処理は冪等。当日ロック済み・無効トピックは ack。現行セットが 3 件で、未読が 0 かつ未アーカイブ既読だけの **同日** は追加生成しない（ロックが無くても ack）。現行セットが 3 未満で未アーカイブ既読だけのときは、保存成功後にそれらをアーカイブし、残り件数が 3 になるよう生成する（既読のみで 1〜2 件なら 3 件生成）。未読と既読が混在する同日は不足分だけ生成し、未読が残るあいだは既読をアーカイブしない。未アーカイブ既読が無いときは従来どおり不足分のみ。**翌 JST 日** の Cron は未アーカイブ既読があるトピック（現行セットが 3 未満でも、未読と既読の混在でも）をキューに載せ、保存に成功したら未アーカイブ既読をアーカイブし、残っていた未読を捨てたうえで新しい 3 件を保存する（既読を除いたあと 3 件になる）。未アーカイブ既読が無い日は、従来どおり不足分の生成のみ。`maxBatchSize` は 1。AI 失敗は retry。JSON 不正や未知モデルは ack。アーカイブは生成物を 1 件以上保存できた処理に限り、0 件保存や AI 失敗では行わない。必要件数がそろいロックできたときに Push を 1 通 enqueue する。

画面:

- `/daily-input` — トピック一覧（行ごとに編集・削除、追加ダイアログ）
- `/daily-input/topics/:topicId` — トピック詳細（現行セット最大 3 件、既読・保存、再試行。`canRetry` 中は 2 秒ポーリング）
- `/daily-input/saved` / `/daily-input/saved/:topicId` — 保存済み
- `/daily-input/archive` — アーカイブ済み生成物の平坦一覧（トピック名・題名・内容・保存・削除までの日数）

ハンバーガーメニューから学習記録（`/`）とデイリーインプット（`/daily-input`）へ遷移する。

Push: title `デイリーインプット`、body はトピック名、`data.url = "/daily-input/topics/{topicId}"`、tag `daily-input:{topicId}:{jstDate}`。通知タップの遷移は [push.md](push.md)。

## 変更するとき

文字数・URL・重複の規則は `shared/daily-input.ts`。API なら `pnpm test:worker`、画面契約なら `pnpm test:e2e`。[testing.md](../testing.md)。実推論・Neurons・preview の作成確認は [manual-checklist.md](../manual-checklist.md)。

## 入口

- `src/worker/routes/daily-input-topics.ts`
- `src/worker/routes/daily-inputs.ts`
- `src/worker/lib/dailyInputDb.ts`
- `src/worker/lib/dailyInputGeneration.ts`
- `src/worker/index.ts` の `queue()` / `scheduled()`
- `shared/daily-input.ts`
- `shared/grapheme.ts`
- `src/react-app/features/daily-input/`
- `cloudflare.config.ts`
- `migrations/0019_daily_input.sql`