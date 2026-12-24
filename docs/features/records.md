# 学習記録

学習日時・学習時間（任意）・タイトル・メモを投稿し、グループ内で終了時刻（`study_datetime` + `duration_minutes`、NULL duration は 0 分）の新しい順に一覧する。カーソルページネーション。編集・削除は投稿者本人。

API のペア規則・カーソルは [api.md](../api.md)。

## 不変条件

- 編集・削除は `record.userId === user.id`
- `studyDatetime` は常に保存される（未指定時は `created_at`）。`durationMinutes` は NULL 可（終了時間なし）
- スタンプはグループメンバーが付与できる。同一ユーザー×同一スタンプは UNIQUE。付与時に Push は出さない
- 引っ張って更新は `sm` 未満のみ。縦スクロールは Layout の `data-layout-scroll` 1 本

## 流れ

一覧: `GET .../records?cursor&limit&userIds` → 所属チェック → `listStudyRecords`。カーソルは base64 の `sortKey|id`。同じページのリアクションを集計して返す。フロントは `useInfiniteQuery`。フィルタはコンポーネント state（全員 / 自分のみ / 指定する）。3択はパネルを開いた時点で出す。メンバー一覧の取得待ち、失敗、空はポップオーバー内に出す。

投稿: `POST` → INSERT → 他メンバーへ `PUSH_QUEUE` を 1 人 1 メッセージ（失敗しても 201）。フロントは一覧を invalidate。

編集・削除: 所属 + 投稿者チェック。削除時 `record_reactions` は CASCADE。Push は出さない。

スタンプ: POST で付与（重複 409 `already_reacted`）、DELETE で取消。一覧キャッシュを楽観更新し、`onSettled` で invalidate。長押しでユーザー一覧（`created_at, id` 昇順）。`mutationKey` ごとに `isMutating` を見て、同じスタンプ操作が他に進行中の間は invalidate しない（invalidate は await しない）。

一覧の再取得・追加ページ: 初回取得のみ失敗したときは全面エラーと再試行。既に `data` があるときは一覧を残し、追加ページ失敗はフッターにメッセージと再試行、Pull 等の更新失敗は一覧下に控えめな再試行を出す。

PTR: ホーム画面の `PullToRefresh` が `recordsQueryKeys.list(groupId)` を invalidate。ジェスチャの純関数は `src/react-app/app/shell/pullRefresh.ts` / `pullGesture.ts`。

## 記録フォーム

- 時刻の入力はユーザー設定 `timeInputMode`（`default`＝平面のドラムロール。時は 0–23、分は 5 分刻み。どちらも循環し、0 時の前は 23 時、0 分の前は 55 分。開いただけでは既存の分を変えず、指の移動で位置を動かし、離すと慣性で滑り、止まったときか項目タップで中央の行へ揃えて更新する。ドラッグ中と慣性中の再操作では位置補正しない。列は `touch-none`。`analogClock`＝アナログ時計。既定 `default`。DB は `default` / `analog_clock`）。日付はカレンダー共通。アナログ時計の目盛りは 5 分刻み（操作時のみ丸め）。
- `durationMinutes` は 1〜1439 の任意分。時間帯の確定は 1 分以上。
- 終了が翌日にまたがるとき表示は `翌H:MM`（例: 24:00 相当は `翌0:00`）。開始には付けない。
- 開始または時間帯の終了が現在より後のときオレンジ系の警告を出すが、投稿・保存は止めない（エラーではない）。
- 時計面は常時 `touch-none` で、タッチ・ペンのドラッグ選択に対応する。`pointercancel` では確定せず、主ボタン以外とマルチタッチは無視する。`setPointerCapture` が失敗してもタップ選択は続行する。
- 送信中（投稿・保存）は Escape・オーバーレイ・キャンセルでモーダルを閉じられない。
- 投稿モーダルは開くたびに内側を再マウントし、入力値とエラー表示を初期化する。

## 変更するとき

スキーマは `shared/schemas.ts`。画面契約なら `pnpm test:e2e`。API なら `pnpm test:worker`。[testing.md](../testing.md)。

## 入口

- `src/worker/routes/records.ts`
- `src/react-app/features/records/list/RecordsList.tsx`
- `src/react-app/features/records/api/useRecords.ts`
- `src/react-app/app/shell/PullToRefresh.tsx`
