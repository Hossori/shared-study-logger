# 設計判断

大きな技術選定・アーキテクチャ変更の前に確認する。

### Hono / D1 を維持

Python Workers（FastAPI）は無料プランの CPU 制限・コールドスタート・ツールチェーン二重化で不利。PostgreSQL（Hyperdrive）はエッジ恩恵が薄れ運用対象が増えるため、D1（SQLite）を維持する。

### Zustand + TanStack Query の併用

サーバー状態のキャッシュが必要なため併用する。役割分担は [features/state-management.md](features/state-management.md)。

### Service Worker は `injectManifest`

`push` / `notificationclick` / `pushsubscriptionchange` の独自ハンドラが必要なため。`generateSW` に戻すとこれらのハンドラが失われる。

### Push は Queue で非同期

投稿 API の CPU・サブリクエストを圧迫しないため。送信は `queue()` 側。1 人 1 メッセージにし、1 件の失敗が他メンバーへ波及しないようにする。

### デイリーインプット の生成も Queue で非同期

作成・再試行・Cron は `DAILY_INPUT_QUEUE` に積む。HTTP と Cron は Workers AI を直接呼ばない。Free の CPU 10 ms とサブリクエスト上限を、作成 API でも避けるため。デイリーインプット Queue の `maxBatchSize` は 1。契約は [features/daily-input.md](features/daily-input.md)。

### デイリーインプット の文字数は画面と同じ数え方

既存 API の `maxLength` は JS コードポイント上限。デイリーインプットの入力・残り文字数・API 拒否・保存前の切り詰めは、`Intl.Segmenter` で画面の文字数として数える（`shared/grapheme.ts`）。フォームと Worker は `shared/daily-input.ts` を共有する。OAS の `maxLength` はそのままにし、画面の文字数上限は `shared/schemas.ts` の overlay。D1 の CHECK だけは SQLite の `length()` なので、保存 200 / 2000 文字に対し標準絵文字で 1 文字最大 10 コードポイント想定で `2000` / `20000`（保存上限 × 10）とする。

### デイリーインプット の重複は正規化一致

同じ `topic_id` の既存生成物に対し、NFKC・trim・連続空白圧縮・ASCII 小文字化のあと題名または本文が一致したら捨てる。編集距離などのあいまい一致は入れない。誤検知で有効な生成物を捨てやすいため。不足時はロックを立てず、同じ呼び出し内で AI を再実行しない（Neurons 節約）。

### Workers AI は development でバインドしない

Workers AI にローカル模擬は無く、バインドすると remote 接続が必須になる。`development`（`pnpm dev` / e2e）と `test` では AI を付けず、資格情報なしで起動する。本番は `bindings.ai({ dev: { remote: true } })`。preview は `AI` と preview 専用 `daily-input-preview` Queue を付け、本番 Queue と Cron は付けない。設定正本は `cloudflare.config.ts`。

### 生成モデルは JSON Mode に依存しない

既定は `@cf/google/gemma-4-26b-a4b-it`、切替は `@cf/zai-org/glm-4.7-flash`。公式 JSON Mode の対応一覧にこの 2 モデルは無い。thinking を切り、本文から JSON を取り出して Zod で検証する。

### フロント API は axios（`api.ts`）

学習目的で採用。インターセプターで `ApiError` 変換・JSON ヘッダ付与を集約する。呼び出し側は `apiGet` / `apiPost` / `apiPatch` / `apiDelete`。Worker 側は `fetch` / Web 標準のまま。

### `react-router` data router

`createBrowserRouter` + `RouterProvider`（パッケージ名は `react-router`）。SPA フォールバックは `assets.not_found_handling: "single-page-application"`。ルート構成は [features/routing.md](features/routing.md)。

### `components/ui/` のみ切り出す

Atomic Design の 5 階層はコンポーネント数が少なく過剰で、`features/` のドメイン構成と衝突しやすい。ドメイン非依存の汎用 UI（Button / FormField / ErrorMessage 等）だけ `components/ui/` へ置く。確認ダイアログの見た目（`ConfirmDialog`）は `ui/`、Context / Promise 解決を持つ `ConfirmProvider` と `useConfirm` は `components/` 直下。

フォームの項目見出しは `FieldTitle`（`id`）とコントロールの `aria-labelledby` で accessible name を付ける。見出しクリックで入力へフォーカスさせない。ラベルクリックで操作したい Radio / Checkbox だけ本物の `<label>`（`Label` / `FieldLabel`）。

### オーバーレイ: Dialog / Drawer / AlertDialog

記録・プロフィール・パスワード・ConfirmDialog は `Dialog` の下端ボトムシート。幅と高さの両方が 640px 以上のときだけ中央に置く。キーボードでシートを上げる条件は [features/pwa.md](features/pwa.md)。アプリ内通知だけモバイルで Base UI `Drawer`（スナップ 0.5 / 1）に分岐し、高さ変更をスワイプで行う。`AlertDialog` は常にビューポート中央。

### テーマは `html.dark` + localStorage

shadcn / Tailwind のセマンティックカラー（`:root` と `.dark`）に合わせ、クラス戦略で切り替える。未保存時だけ `prefers-color-scheme` に追従し、トグル後は `localStorage` の明示値を優先する。FOUC 防止の初期化は `index.html` のインラインスクリプトと `src/react-app/lib/theme.ts` でキーを揃える。React 側の現在値は `stores/preferencesStore.ts` が同じ純関数で初期化する。

フロントの依存は `app` / `pages` → `features` → `components` / `lib` / `hooks` / `stores`。feature は他 feature を import しない。画面の合成は `pages` と `app/shell` が行う。

### OpenAPI 正本 + Orval Zod 生成

学習目的で HTTP の形の正本を [openapi/api.yaml](../openapi/api.yaml) に置き、[orval](https://orval.dev/)（Zod v4、`client: 'zod'`）で [shared/generated/api.zod.ts](../shared/generated/api.zod.ts) を生成する。Hono ルートと axios 呼び出しは維持し、生成ファイルは手編集しない。

OAS に載せきれないものは [shared/schemas.ts](../shared/schemas.ts) の overlay に残す。横断制約（例: `studyDatetime` と `durationMinutes` の組）、リクエストの `trim`、Hono のクエリ正規化（`userIds` の preprocess、`limit` の coerce）、カーソル中身（`sortKey|id`）は OAS / 生成 Zod だけでは表現しない。

Hono ルートは生成されないためパスのドリフトは worker テストと OAS の両方を見る。axios / TanStack Query クライアントは生成しない。Zod Mini は既存 `ZodType` との互換とバンドル都合で不採用。`strictObject` は現行の未知キー strip と非互換なので不採用（`z.object` の strip を維持）。

代替として `@hono/zod-openapi`（Zod 正本から OAS を出す）はあるが、今回の学習目的は OAS 正本なので Orval を採る。エラーコードごとの網羅 OAS 分岐は書かず、ハンドラ側に残す。

画面の送信前は機能横の手書き UX スキーマを `safeParse` し、成功値を `@shared/schemas` のリクエストスキーマ（overlay 含む）へ `pipe` してから送る。レスポンスは Orval 生成 Zod を `parse` する（フロントは `src/react-app/lib/api.ts`、Worker 成功 JSON は `jsonParsed`）。不一致は成功ボディにしない。Worker の受信ボディは HTTP 契約スキーマの `safeParse` で 400 とし、UX スキーマではない。

### PWA: 縦固定と端スワイプ抑止は採らない（2026-11-08）

縦画面固定も端スワイプによる履歴移動の事前阻止も 2026-11-08 時点の iOS PWA では実現できないため、横画面と履歴移動を許可する。詳細は [features/pwa.md](features/pwa.md)。
