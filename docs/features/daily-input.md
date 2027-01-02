# デイリーインプット

ログインユーザー本人向けの学習インプット。有効なトピックごとに未読を 3 件そろえる。トピック詳細には未読、まだアーカイブしていない既読、および次の日次処理までの保存済みを出す。生成は HTTP と Cron が Workers AI を直接呼ばず `DAILY_INPUT_QUEUE` に積む。設定は [README.md](../../README.md)、HTTP は [api.md](../api.md)、テーブルは [data-model.md](../data-model.md)。

## 不変条件

- 対象はログイン中の本人だけ。他人の `topicId` / `inputId` は 404
- 有効トピック（`enabled = 1`）はユーザーあたり最大 3。画面の削除は無効化。再有効化 UI は無い
- 未読は削除せず数に含め、不足分だけ 1 回の AI 呼び出しでまとめて依頼する
- **06:00 日次**: 未ロックトピックは `dailyPrep: true` で prep＋不足分生成。前日以前作成で当日既にロック済み（早朝再試行成功など）は `dailyPrep` + `prepOnly` で prep のみ。当日作成でロック済みは日次 enqueue しない。作成・再試行は `dailyPrep` なしで不足分の生成のみ
- 未読がすでに 3 件なら AI を呼ばず当日ロックする
- 「その日」とロックキーは `Asia/Tokyo` の `YYYY-MM-DD`。処理完了時に `(topic_id, jst_date)` でロック
- `generation_needs_retry = 1` のときだけ再試行（1 ボタン）。生成失敗・0 件・一部保存・enqueue 失敗で立て、正常完了で消す。00:00〜05:59 JST の前日正常完了ブロックは従来どおり
- 文字数は画面と同じ数え方（`shared/grapheme.ts`）。フォームと Worker は `shared/daily-input.ts` を共有
  - トピック名 1〜40 文字、内容 1〜500 文字
  - 生成プロンプトの目安: 題名 15〜30 文字程度、本文 150〜250 文字程度（1 件 1 知識・具体的事実中心）。超過しても切らない
  - DB 保存時だけ題名 200・本文 2000 文字まで末尾切り詰め。JSON で空になる件だけ除外
  - D1 CHECK は `length() <= 2000` / `<= 20000`（保存上限 × 10。`shared/daily-input.ts`）
- 既存題名（最大 20 件）をプロンプトに渡す
- 無効化時は未読・既読・アーカイブをすべて削除し、保存済みだけ残す（期限前後を問わない）
- 既読直後は詳細に残し、既読ボタンは「既読」表示。アーカイブ一覧には出さない。7 日の起点は `archived_at`
- 保存直後は詳細に「保存済み」で残す。翌日 06:00 の日次と同タイミングで `topic_detail_visible = 0`。保存済み一覧では引き続き見られる
- 詳細は未読が 3 件に足りないとき不足分の空き枠を出し、生成中は各枠にスピナー
- 新規未読を足して処理が完了したときだけ Push を 1 通。通知が届かなくても生成と表示は行う
- 既定モデルは `DAILY_INPUT_MODEL=@cf/google/gemma-4-26b-a4b-it`。許可は `@cf/zai-org/glm-4.7-flash` も。JSON Mode 非依存、`inputs` 配列を Zod 検証
- `development` / `test` は AI 未バインド。preview は専用 Queue、Cron なし

## 流れ

作成・再試行・Cron はいずれも `DAILY_INPUT_QUEUE`。メッセージは `{ topicId, userId, jstDate, dailyPrep?, prepOnly? }`。Cron は未ロック向け生成と、ロック済み・前日以前作成向け `prepOnly` を送る。未読が 3 件未満のときだけ不足分を 1 回の AI でまとめて生成する。

画面:

- `/daily-input` — トピック一覧とトピック・保存済み・アーカイブの切替
- `/daily-input/topics/:topicId` — 詳細（再試行 1 つ。生成待ちのあいだだけ 2 秒ポーリング）
- `/daily-input/saved` / `/daily-input/saved/:topicId` — 保存済み（一覧への戻りリンクのみ）
- `/daily-input/archive` — アーカイブ平坦一覧

## 変更するとき

文字数・保存規則は `shared/daily-input.ts`。`pnpm test:worker` / `pnpm test:e2e`。[testing.md](../testing.md)。

## 入口

- `src/worker/routes/daily-input-topics.ts`
- `src/worker/routes/daily-inputs.ts`
- `src/worker/lib/dailyInputDb.ts`
- `src/worker/lib/dailyInputGeneration.ts`
- `shared/daily-input.ts`
- `migrations/0019_daily_input.sql` / `0020_daily_input_topic_detail_visible.sql`
- `src/react-app/features/daily-input/`