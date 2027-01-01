# デイリーインプット

ログインユーザー本人向けの学習インプット。有効なトピックごとに、生成の目標は **未読 3 件** とする。トピック詳細には、未読と未アーカイブの既読が並ぶ（混在時は一時的に 3 件を超えうる）。不足分の生成は HTTP と Cron が Workers AI を直接呼ばず、`DAILY_INPUT_QUEUE` に積む。設定と Queue 作成は [README.md](../../README.md)。HTTP の形は [api.md](../api.md)、テーブルは [data-model.md](../data-model.md)。

## 不変条件

- 対象はログイン中の本人だけ。他人の `topicId` / `inputId` は 404
- 有効トピック（`enabled = 1`）はユーザーあたり最大 3。画面の削除は無効化で、行は残す。再有効化 UI は無い
- 1 トピックあたりの生成目標は **未読 3 件**。既存の未読は削除せず数に含め、不足分だけ AI で足す。未アーカイブ既読は生成成功後にアーカイブし、詳細から外す
- 「その日」とロックキーは `Asia/Tokyo` の `YYYY-MM-DD`
- ロックは、当日の日次処理または Queue 処理で「その日の生成サイクルが完了した」とき INSERT。例: 未読 3 件かつ未アーカイブ既読なしで生成不要だった日、未読 3 件に足りてロックできた日、未読 3 件のまま既読だけアーカイブした日。`(topic_id, jst_date)` は UNIQUE
- `daily_input_topics.generation_needs_retry = 1` のときだけ再試行可能（`canRetry` / `POST .../retry`）。生成失敗・0 件保存・enqueue 失敗で立て、当日処理が正常完了したら消す。前日が正常完了している場合、00:00〜05:59 JST は再試行不可（06:00 Cron 後は日次処理の結果に従う）
- 文字数は画面と同じ数え方（`shared/grapheme.ts` の `Intl.Segmenter`）。フォームと Worker は `shared/daily-input.ts` と共有する
  - トピック名: 1〜40 文字
  - トピック内容: 1〜500 文字
  - 生成物の題名・本文: プロンプトでは題名 1〜40・本文 1〜160 文字と指示するだけ（超過しても捨てない）。保存時は題名 200・本文 2000 文字まで末尾切り詰め。JSON で `title` / `body` が取れず空になる件だけ除外する
  - DB の CHECK は SQLite の `length()` のみ使えるため、アプリの 200 / 2000 文字と同じ数え方は載せられない。標準絵文字で 1 画面の文字が最大 10 コードポイントになりうる想定で `length() <= 2000` / `<= 20000`（`shared/daily-input.ts` の保存上限 × 10）
- 既存題名（最大 20 件）をプロンプトに渡し、繰り返しを抑える。正規化による重複除去はしない
- 必要件数に足りなければ部分保存し、`generation_needs_retry` を立ててロックしない。同じ呼び出しで AI を再実行しない
- 無効化時、未読、未アーカイブの既読、および `archived_at` が 7 日削除猶予内の既読（未保存）は消す。保存済みは残し、`topic_id` は維持する
- 既読（`POST .../read`）は `status = read` と `read_at` を立てる。7 日カウントの起点は `archived_at`（既読直後は詳細に残し、アーカイブ一覧には出さない）
- 生成で **1 件以上** INSERT できたとき、当該トピックの未アーカイブ `read` に `archived_at` を入れる（INSERT のあと）。0 件保存・INSERT 失敗では既読も未読も変えない
- 未読がすでに 3 件で未アーカイブ既読だけ残っているときは AI を呼ばず既読のみアーカイブし、当日ロックする（未読はそのまま）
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

再試行: `POST /api/daily-input/topics/:topicId/retry` → `generation_needs_retry` があり、かつ 00:00〜05:59 JST の前日正常完了ブロックに掛からないときだけ enqueue。不可なら 409 `not_retryable`。enqueue 失敗は 503 `enqueue_failed` で失敗フラグを残す。

Cron（本番 `0 21 * * *`、06:00 JST）: `scheduled()` が `archived_at` 起点で期限切れ既読を削除したあと、対象トピックを `DAILY_INPUT_QUEUE.sendBatch` する。生成そのものは Queue 側。06:00 JST は Neurons リセット（09:00 JST）より前。枠切れならロックを立てず、画面の再試行で回復する。

Queue: メッセージは `{ topicId, userId, jstDate }`。処理は冪等。当日ロック済み・無効トピックは ack。Cron は当日未ロックの有効トピックを載せる。**未読が 3 件以上で、未アーカイブ既読が無い**ときは生成せずロックだけ書いて ack。未読不足のときは `3 - 未読数` 件を生成し、保存できる件を **INSERT してから** 未アーカイブ既読をアーカイブする（未読は削除しない）。未読が 3 件のまま未アーカイブ既読だけあるときは AI なしで既読のみアーカイブし当日ロックする。混在・同日・翌 JST 日は同じルール。0 件保存・JSON 不正では既読も未読も変えず `generation_needs_retry` を立てて ack。AI 例外は retry。`maxBatchSize` は 1。未読が 3 件に達し必要件数がそろってロックできたときに Push を 1 通 enqueue する（既読のみアーカイブで終わった場合は Push しない）。

画面:

- `/daily-input` — トピック一覧（行ごとに編集・削除、追加ダイアログ）
- `/daily-input/topics/:topicId` — トピック詳細（現行セット、既読・保存、再試行。作成直後と再試行直後など生成待ちのあいだだけ 2 秒ポーリング）
- `/daily-input/saved` / `/daily-input/saved/:topicId` — 保存済み
- `/daily-input/archive` — アーカイブ済み生成物の平坦一覧（トピック名・題名・内容・保存・残り 1 日未満と期限切れは「まもなく削除」）

ハンバーガーメニューから学習記録（`/`）とデイリーインプット（`/daily-input`）へ遷移する。

Push: title `デイリーインプット`、body はトピック名、`data.url = "/daily-input/topics/{topicId}"`、tag `daily-input:{topicId}:{jstDate}`。通知タップの遷移は [push.md](push.md)。

## 変更するとき

文字数・保存規則は `shared/daily-input.ts`。API なら `pnpm test:worker`、画面契約なら `pnpm test:e2e`。[testing.md](../testing.md)。実推論・Neurons・preview の作成確認は [manual-checklist.md](../manual-checklist.md)。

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