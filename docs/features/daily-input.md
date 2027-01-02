# デイリーインプット

ログインユーザー本人向けの学習インプット。有効なトピックごとに未読を 3 件そろえる。生成物の生存状態は `unread` / `read` / `archived` / `saved`。設定は [README.md](../../README.md)、HTTP は [api.md](../api.md)、テーブルは [data-model.md](../data-model.md)。

## 不変条件

- 対象はログイン中の本人だけ。他人の `topicId` / `inputId` は 404
- 有効トピック（`enabled = 1`）はユーザーあたり最大 3。画面の削除は無効化（削除済みトピック）。再有効化 UI は無い
- 未読は削除せず数に含め、不足分だけ 1 回の AI 呼び出しでまとめて依頼する
- **06:00 JST 整理**（`processDailyInputOrganization`）: 期限切れ `archived` の削除、既読の `archived` への移行、詳細表示中の保存済みを詳細から外す。保存日と処理日は比べない
- **同日作成かつ当日ロック済み**のトピックだけ、その朝は整理も生成もしない
- **06:00 生成**: 整理のあと、当日未ロックの有効トピックへ `fromDailySchedule: true` で Queue に積む
- 作成・再試行は生成だけ（整理しない）。`fromDailySchedule` なし
- 日次生成の全部失敗は失敗通知（題「デイリーインプット」、本文は `{トピック名}の生成に失敗しました`）。一部保存は生成した旨の通知（本文トピック名）
- 再試行は `generation_needs_retry = 1` かつ有効トピックかつ `generation_in_progress = 0` のときのみ Queue に積む。`generation_in_progress` は Queue 送信前に 1、送信失敗または Queue 処理完了で 0。日次 enqueue が 1 トピックで失敗しても他トピックは続行し、失敗分は `generation_needs_retry = 1`
- 文字数・切り詰めは `shared/daily-input.ts`（従来どおり）

## ローカル D1 の作り直し

`0019` に 4 状態と `topic_detail_visible` をまとめた。`0020` は無い。**preview と本番の D1 は触らない**。

旧 `0019` / `0020` を適用済みのローカル DB はスキーマが食い違うため作り直す。

```bash
rm -rf .wrangler/state/v3/d1
pnpm dev:local   # または worker テストが使う手順でマイグレーションを再適用
```

`migrations/` は起動時に順に適用される。デイリーインプットのデータは消える。

## 流れ

- Queue メッセージ: `{ topicId, userId, jstDate, fromDailySchedule? }`
- 画面: `/daily-input`（タブ付き一覧）、`/daily-input/topics/:topicId`（削除済みトピックも表示）、`/daily-input/saved`（平坦一覧）、`/daily-input/archive`（`status=archived`）

## 変更するとき

`shared/daily-input.ts` / `shared/daily-input-lifecycle.ts`。`pnpm test:worker` / `pnpm test:e2e`。[testing.md](../testing.md)。

## 入口

- `src/worker/lib/dailyInputOrganization.ts` — 日次整理
- `src/worker/lib/dailyInputGeneration.ts` — Queue 生成
- `src/worker/lib/dailyInputRetry.ts` — 再試行の可否と enqueue
- `src/worker/lib/dailyInputDb.ts`
- `shared/daily-input-lifecycle.ts`
- `migrations/0019_daily_input.sql`