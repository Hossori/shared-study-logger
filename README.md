# 学習記録シェア (shared-study-logger)

グループ単位で学習記録を共有し、メンバーが記録を投稿すると他のメンバーへ Web Push 通知で
知らせる学習記録共有アプリです。ログインユーザー本人向けの デイリーインプット も扱います。Cloudflare Workers 上に単一の Worker（API + 静的アセット配信）
としてデプロイされ、PWA としてスマートフォンのホーム画面にも追加できます。

このプロジェクトの正本ドキュメントは、この `README.md`（セットアップ・デプロイ）・
[`docs/architecture.md`](docs/architecture.md)・
[`docs/api.md`](docs/api.md)・
[`docs/data-model.md`](docs/data-model.md)・
[`docs/testing.md`](docs/testing.md)・
`openapi/api.yaml`（HTTP 契約）・
`migrations/` 配下のマイグレーションファイル（gitで管理されているもの）です。

## 主な機能

- 固定アカウント方式のログイン／ログアウト（事前に管理者が登録したユーザーのみ利用可能）
- 所属グループの切り替え（複数グループに所属している場合）
- 学習記録の投稿（学習日時・学習時間（任意）・タイトル・メモ）とカーソルページネーションによる一覧表示
- ライト / ダークテーマ切替（未保存時は OS の `prefers-color-scheme` に従う）
- 記録へのスタンプ（リアクション）、メンバー絞り込み
- マイページでのプロフィール編集・パスワード変更、アプリ内お知らせ
- 管理者画面（ユーザー・グループ・所属・お知らせの管理。`users.role = ADMIN` のみ）
- 記録投稿時、同じグループの他メンバーへ Web Push 通知を送信（Cloudflare Queues 経由）
- 本人向けデイリーインプット（トピック管理、Workers AI による日次生成、既読・保存・アーカイブ。生成は Cloudflare Queues 経由）
- PWA 対応（ホーム画面への追加、Service Worker によるオフラインキャッシュ、Push 通知受信）

## 技術スタック

| 分類             | 技術                                                                                                                                  |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| フロントエンド   | React 19 + Vite 7、TypeScript                                                                                                         |
| 状態管理         | Zustand（UI状態）、TanStack Query（サーバー状態・キャッシュ）                                                                         |
| API通信          | axios（`src/react-app/lib/api.ts`でinterceptorを使い共通エラーハンドリング）                                                          |
| スタイリング     | Tailwind CSS v4（`@tailwindcss/vite`）、`clsx`（条件分岐によるクラス名組み立て。`src/react-app/lib/utils.ts`の`cn()`ヘルパー経由で使用） |
| コード整形       | Prettier + `prettier-plugin-tailwindcss`（Tailwindクラスの並び順を自動統一。`pnpm run format` / `pnpm run format:check`）             |
| バックエンド     | Hono（Cloudflare Workers 上で動作するAPIフレームワーク）                                                                              |
| インフラ         | Cloudflare Workers（単一Worker + Static Assets）                                                                                      |
| データベース     | Cloudflare D1（SQLite互換）                                                                                                           |
| セッションストア | Cloudflare Workers KV                                                                                                                 |
| 非同期処理       | Cloudflare Queues（Push通知と デイリーインプット 生成。それぞれ DLQ 付き）                                                                     |
| 生成             | Workers AI（デイリーインプット。本番・preview でバインド）                                                                                    |
| Push通知         | Web Push（VAPID）、`@pushforge/builder`                                                                                               |
| PWA              | `vite-plugin-pwa`（`injectManifest`戦略）、Workbox                                                                                    |
| バリデーション   | Zod（`openapi/api.yaml` を正本に Orval で `shared/generated/` を生成し、`shared/schemas.ts` が差分を補う。フロント・Worker 共通）    |

## データモデル

D1 のテーブル定義・ER図・インデックス・マイグレーション運用については [docs/data-model.md](docs/data-model.md)。機能の地図は [docs/architecture.md](docs/architecture.md)。

## ディレクトリ構成（概要）

```
shared-study-logger/
  src/
    worker/            # Hono API + Cloudflare Queuesコンシューマ（バックエンド）
      index.ts           # fetch(Hono app)、queue()、scheduled() をexport
      routes/            # auth / users / groups / records / push / notifications / daily-input-* / admin-* の各エンドポイント
      lib/               # 認証・セッション・DBアクセス・Push送信・デイリーインプット生成・応答検証のヘルパー
      middleware/        # 認証・管理者・クライアント API 版のミドルウェア
      types/env.d.ts     # cf workers types が生成しないシークレットの型補完
    react-app/         # Reactフロントエンド
      app/               # 起動、ルータ、ガード、シェル、横断エフェクト
      pages/             # URL に対応する画面（複数 feature の合成）
      features/          # 認証・グループ・記録・通知・Push・PWA・daily-input（他 feature を import しない）
      stores/            # アプリ全体の設定（preferencesStore。正本は localStorage）
      components/        # 共有 UI。ui/ はドメイン非依存（shadcn 系の Button, Field, ErrorMessage 等）
      hooks/             # 共有 hook
      lib/               # api.ts(axios) / theme.ts / utils.ts（cn）
  openapi/
    api.yaml           # HTTP 契約の正本（変更後は pnpm openapi:generate）
  shared/
    schemas.ts         # Zodスキーマのファサード（Worker/フロント共通。生成物 + 差分）
    generated/         # Orval 生成の Zod（手編集しない）
  migrations/           # D1マイグレーション
  scripts/              # seed-users.mjs（初期ユーザー・グループ投入）と各種 check スクリプト
  public/
    sw.ts               # カスタムService Worker（injectManifestのソース）
    manifest.webmanifest
    icons/
  cloudflare.config.ts  # Worker デプロイ・バインド ID・D1 migration（cf d1）の正本
```

## セットアップ手順（ローカル開発）

### 1. 依存関係のインストール

```bash
pnpm install
```

### 2. Cloudflareリソースの準備

このプロジェクトは D1（`shared-study-logger-db`）・KV（`SESSIONS`）・Queue（`push-notifications` /
`push-notifications-dlq` / `daily-input` / `daily-input-dlq`）・Workers AI を利用します。
`cloudflare.config.ts` に本番リソースの ID が設定されていますが、
ローカル開発では Vite / Miniflare がローカル永続化（`.cloudflare/state`）を使うため、追加の準備は不要です。
別環境で作り直す場合は以下を参考にしてください。

```bash
pnpm exec cf d1 create --name shared-study-logger-db
pnpm exec cf kv namespaces create --title SESSIONS
pnpm exec cf queues create --queue-name push-notifications
pnpm exec cf queues create --queue-name push-notifications-dlq
pnpm exec cf queues create --queue-name daily-input
pnpm exec cf queues create --queue-name daily-input-dlq
# preview 用（本番 Queue には接続しない）
pnpm exec cf queues create --queue-name daily-input-preview
pnpm exec cf queues create --queue-name daily-input-preview-dlq
# cloudflare.config.ts の d1 id / kv id を出力内容に置き換える
```

Workers AI にローカル模擬はありません。`development`（`pnpm dev`）と CI の e2e は AI をバインドしないため、Cloudflare トークンなしで起動できます。
本番は `AI` を `dev: { remote: true }` でバインドします。ローカルで本番モードの remote 推論を行うと、実アカウントの Neurons を消費します。
preview の作成・再試行確認にも AI バインディングが必要です。契約は [`docs/features/daily-input.md`](docs/features/daily-input.md)。

### 3. ローカルD1へのマイグレーション適用

```bash
pnpm exec cf d1 migrations apply de455ad0-4b51-491f-aaab-92e456e0ed37 --local
```

### 4. 環境変数（`.dev.vars`）の設定

プロジェクトルートに `.dev.vars` ファイルを作成し、以下の3つの環境変数を設定します
（`.gitignore` で除外済みのためコミットされません）。

```ini
VAPID_PUBLIC_KEY=（VAPID公開鍵、base64url文字列）
VAPID_PRIVATE_KEY=（VAPID秘密鍵、JWK形式のJSON文字列）
VAPID_ADMIN_CONTACT=mailto:admin@example.com
```

VAPID鍵ペアは `@pushforge/builder` のCLIで生成できます。

```bash
pnpm exec pushforge vapid
```

> 環境変数についての詳細は「環境変数・シークレット一覧」を参照してください。

### 5. サンプルユーザー・グループの投入

```bash
pnpm seed
```

管理者（`admin@example.com` / `ChangeMe123!`）とテストユーザー（`test@example.com`）の
2名、サンプルグループ3件、所属、動作確認用の学習記録（2つ目のグループに61件）がローカルD1に
投入されます。固定IDと `INSERT OR IGNORE` で冪等なので再実行しても重複しません。
ローカルD1を作り直して投入し直す場合は `pnpm seed:reset` を使います。

### 6. 開発サーバーの起動

```bash
pnpm dev
```

`http://localhost:5173`（ポートが使用中の場合は`5174`等に自動変更）でアクセスできます。
上記のサンプルアカウントでログインできます。

## 環境変数・シークレット一覧

| 名前                  | 用途                                                            | ローカルでの設定方法 | 本番での設定方法                          |
| --------------------- | --------------------------------------------------------------- | -------------------- | ----------------------------------------- |
| `VAPID_PUBLIC_KEY`    | Web Push購読(`applicationServerKey`)およびVAPID署名に使う公開鍵 | `.dev.vars`          | `pnpm exec cf workers secrets update VAPID_PUBLIC_KEY --worker shared-study-logger`    |
| `VAPID_PRIVATE_KEY`   | VAPID署名生成に使う秘密鍵（JWK形式、要秘匿）                    | `.dev.vars`          | `pnpm exec cf workers secrets update VAPID_PRIVATE_KEY --worker shared-study-logger`   |
| `VAPID_ADMIN_CONTACT` | VAPID JWTの`sub`クレームに使う連絡先（`mailto:`形式推奨）       | `.dev.vars`          | `pnpm exec cf workers secrets update VAPID_ADMIN_CONTACT --worker shared-study-logger` |

`cf workers types` が生成する `worker-configuration.d.ts` はこれらのシークレット/varsを
型付けしないため、`src/worker/types/env.d.ts` でグローバル`interface Env`の宣言マージにより
型を補完しています（`pnpm run cf-typegen` を再実行しても上書きされません）。

D1・KV・Queue・AI のバインディング（`DB` / `SESSIONS` / `PUSH_QUEUE` / `DAILY_INPUT_QUEUE` / `AI`）と
`DAILY_INPUT_MODEL` は `cloudflare.config.ts` で設定済みのため、環境変数としての追加設定は不要です。
`development` と `test` には `AI` がありません。
`VAPID_*` 3つは `cloudflare.config.ts` で `bindings.secret()` として宣言し、値は上表のとおりローカルでは `.dev.vars`、preview／本番では `cf workers secrets update` で渡します。

## ビルド・検証

ローカル開発は `pnpm dev`（`vite`）。本番ビルドは `pnpm build`（`tsc -b` のあと `vite build` で
`.cloudflare/output` にデプロイ用 Build Output を生成。ローカル確認用に `dist/` も出力される）。
preview 用は `pnpm run build:preview`（`vite build --mode preview`）。整形は
`pnpm run format` / `pnpm run format:check`。

テストとコミット前ゲートは [`docs/testing.md`](docs/testing.md)。
E2E の前提手順は [`e2e/README.md`](e2e/README.md)。
PWA の更新フローと API 版は [`docs/features/pwa.md`](docs/features/pwa.md) と [`docs/api.md`](docs/api.md)。

## サンプルログイン情報（開発用）

- email: `admin@example.com`
- password: `ChangeMe123!`

このアプリは固定アカウント方式（自己登録なし）のため、実運用では管理者が
`scripts/seed-users.mjs` を参考にしたスクリプトやSQLでユーザーを事前登録する必要があります。
上記のサンプルパスワードは開発用です。本番投入時は必ず変更してください。
ロールは `users.role`（`ADMIN` / `USER`）。既存ユーザーのデフォルトは `USER` です。
管理者にする場合は D1 で次を実行します。

```sql
UPDATE users SET role = 'ADMIN' WHERE email = 'admin@example.com';
```

## デプロイ手順（概要）

`main` 上のコミットに SemVer タグ（`vX.Y.Z`）を push すると、CI（`.github/workflows/ci.yml`）が
Quality / Unit / Worker / E2E に成功したあと、production release が D1 と Worker を次の順で
更新します。`develop` → `main` のマージだけでは本番は更新されません。

```bash
git checkout main
git pull origin main
git tag -a v1.1.0 -m "Release v1.1.0"
git push origin v1.1.0
```

1. D1 Time Travel のデータを含む migration 前の復旧ポイントを記録する
2. リモート D1 マイグレーションを適用し、未適用がないことを確認する
3. 同じコミットの Worker と静的アセットをデプロイする（`pnpm build && pnpm run deploy`）

Time Travel の復旧ポイントと、Cloudflare が migration 成功後に保持するバックアップを利用するため、
通常のリリースでは SQL dump の外部保管は行いません。

GitHub リポジトリの Secrets に `CLOUDFLARE_API_TOKEN` と `CLOUDFLARE_ACCOUNT_ID` が必要です。
トークンは対象アカウントに限定し、Worker デプロイには Workers Scripts: Edit、
D1 適用には D1 Edit を付与します（既存バインディング利用時に不足すれば KV / Queues / Workers AI の
必要最小権限を追加）。リリース前に Queues と Workers AI が足りるか確認します。これらは GitHub Environment `production` のシークレットとして設定します。
タグ push がリリース意思になるため、Required reviewers は不要です。

ローカルから直接デプロイする場合は Cloudflare への `pnpm exec cf auth login` が必要です。

### 1. 本番シークレットの設定

`.dev.vars` と同じ値（または本番用に新規生成した値）を対話プロンプトで入力します。

```bash
pnpm exec cf workers secrets update VAPID_PRIVATE_KEY --worker shared-study-logger
pnpm exec cf workers secrets update VAPID_PUBLIC_KEY --worker shared-study-logger
pnpm exec cf workers secrets update VAPID_ADMIN_CONTACT --worker shared-study-logger
```

ローカルとは別に本番用のVAPID鍵ペアを新規生成する場合は、フロント側で参照している
公開鍵（Push購読時の`applicationServerKey`。`GET /api/push/vapid-public-key`経由で
サーバーから取得しているため、フロントのコード変更は不要）も本番用に切り替わることを確認してください。

### 2. production release の設定と実行

GitHub Settings → Environments に `production` を作成し、
`CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` を設定します。
`main` 上のコミットへ `vX.Y.Z` タグを push すると、CI の **Release production** ジョブが
Quality / Unit / Worker / E2E 成功後に D1 migration と Worker deploy を同じコミットで
直列実行します。タグ先が `origin/main` に含まれない場合、D1 を変更せず失敗します。
本番デプロイの起点は `git push origin vX.Y.Z` です。Releases UI でリリースノートを付ける場合は、
先にタグを push してから既存タグで Release を作成してください。

Release summary には migration 前の Time Travel bookmark と復元コマンドが記録されます。
復元は破壊的操作のため、Worker のロールバックだけで復旧できない場合に、影響範囲を確認して
実行してください。

```bash
pnpm exec cf d1 time-travel restore de455ad0-4b51-491f-aaab-92e456e0ed37 --bookmark=<bookmark>
```

緊急時にローカルから D1 を直接操作する場合も、事前に Time Travel の復旧ポイントを確認し、
自動 release と並行させないでください。

### 3. 本番シードの投入（任意）

```bash
ALLOW_REMOTE_SEED=1 node scripts/seed-users.mjs --remote
```

`--remote` は `ALLOW_REMOTE_SEED=1` が無いと失敗する。
サンプルパスワード（`ChangeMe123!`）をそのまま本番で使わないよう、
スクリプト内の値を実運用者向けに変更するか、投入後にパスワードを変更する手段を用意してください。

### 4. デプロイ

通常は `main` 上のコミットに `vX.Y.Z` タグを push すると、D1 migration と
Worker deploy が順に実行されます。
ローカルから出す場合:

```bash
pnpm build && pnpm run deploy
```

（`pnpm deploy` は pnpm 本体の CLI のため、スクリプト実行は `pnpm run deploy` を使います。）
事前に `pnpm build` してから `cf deploy --prebuilt` で、Build Output（`.cloudflare/output`）を
Cloudflare にアップロードします。デプロイ後は発行されたURLで、ログイン〜記録投稿〜
Push通知有効化までのE2E動作確認を行うことを推奨します。

### 5. プレビュー環境

本番の D1 / KV / Queue とは別リソースの Worker `shared-study-logger-preview` で確認する。
`pnpm run deploy`（`cf deploy --prebuilt`）は本番に出すので使わない。
preview は共有環境なので、後から出した PR が Worker と D1 を上書きする。
URL は `https://shared-study-logger-preview.<subdomain>.workers.dev`。
Push 用 Queue は未接続のため Web Push は送らない。デイリーインプット生成は preview 専用 Queue（`daily-input-preview`）を使い、本番の `daily-input` には接続しない。Cron は付けないので、手動の作成・再試行だけ確認できる。

#### 事前準備

自動デプロイの前に、次を済ませる。

1. リポジトリに `preview` ラベルを作成する
2. GitHub Settings → Environments に `preview` を作成する。Required reviewers は付けない
3. Environment `preview` に `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` を設定する
4. トークンは対象アカウントに限定し、Worker デプロイには Workers Scripts: Edit、
   D1 適用には D1 Edit を付与する。preview のデイリーインプット生成には Queues と Workers AI も必要
5. VAPID は `pnpm exec cf workers secrets update <NAME> --worker shared-study-logger-preview --mode preview` で preview Worker にだけ入れる

#### 手動デプロイ

手元から出す場合:

```bash
pnpm run build:preview
pnpm run migrate:preview
pnpm run deploy:preview
```

`node scripts/seed-users.mjs --remote` は本番 D1 向けなので使わない。
preview D1 へ SQL を流す場合は
`pnpm exec cf d1 raw 95d74ca6-3d93-4db0-8f6e-c808da94f516 --mode preview --sql "<SQL>"`。

#### 自動デプロイ

`develop` 向けの同一リポジトリ PR に `preview` ラベルを付けると、
`.github/workflows/preview.yml` が既存 CI の成功後に preview を更新する。
ラベルが付いている間は、その PR への push ごとに再デプロイする。止めるときは `preview` ラベルを外す。
Ready 化では preview しない。成功しても PR へはコメントしない。
結果は Actions の **Deploy preview** で確認する。
ラベルを外して付け直すか、Actions から **Preview** を手動実行すると、push なしでも再デプロイできる。

ラベルは GitHub 上で手で付けても、エージェントに付けさせてもよい。
人が付けたラベルも、エージェントや GitHub App が付けたラベルも `labeled` として workflow を起動する。

## Cloudflareリソース一覧（本番）

| リソース                   | 名前                     | ID / binding                                                    |
| -------------------------- | ------------------------ | --------------------------------------------------------------- |
| D1                         | `shared-study-logger-db` | `de455ad0-4b51-491f-aaab-92e456e0ed37`（binding: `DB`）         |
| KV                         | `SESSIONS`               | `866cf1c34dda41199499692e4252bb6e`（binding: `SESSIONS`）       |
| Queue（producer/consumer） | `push-notifications`     | binding: `PUSH_QUEUE`                                           |
| Queue（Dead Letter Queue） | `push-notifications-dlq` | `push-notifications`コンシューマの`dead_letter_queue`として設定 |
| Queue（producer/consumer） | `daily-input`             | binding: `DAILY_INPUT_QUEUE`                                           |
| Queue（Dead Letter Queue） | `daily-input-dlq`         | `daily-input`コンシューマの`dead_letter_queue`として設定         |
| Workers AI                 | —                        | binding: `AI`（`dev: { remote: true }`）                        |
| Cron                       | `0 21 * * *`（06:00 JST） | `scheduled()`。期限切れアーカイブ削除のあとデイリーインプット生成を Queue へ      |

## Cloudflareリソース一覧（preview）

| リソース | 名前 | ID / binding |
| -------- | ---- | ------------ |
| Worker   | `shared-study-logger-preview` | `cf deploy --prebuilt --mode preview` |
| D1       | `shared-study-logger-db-preview` | `95d74ca6-3d93-4db0-8f6e-c808da94f516`（binding: `DB`） |
| KV       | `shared-study-logger-preview-SESSIONS` | `d3ec52361c2d4305b82010fad748b50e`（binding: `SESSIONS`） |
| Queue（producer/consumer） | `daily-input-preview` | binding: `DAILY_INPUT_QUEUE` |
| Queue（Dead Letter Queue） | `daily-input-preview-dlq` | `daily-input-preview`コンシューマの`dead_letter_queue`として設定 |
| Workers AI | — | binding: `AI` |

preview に Push 用 Queue と Cron は無い。本番の `push-notifications` と `daily-input` には接続しない。

## Push通知・VAPID鍵について

VAPID 鍵の置き場所は「環境変数・シークレット一覧」。送信フロー・iOS 制約は [`docs/features/push.md`](docs/features/push.md)。

## デイリーインプット

画面は `/daily-input`。生成・文字数・重複・ロックの契約は [`docs/features/daily-input.md`](docs/features/daily-input.md)。
Queue 作成、AI バインディング、Neurons、preview 分離は「Cloudflareリソースの準備」とリソース一覧。

## 既知の注意点・制約

Cookie `Secure` の切り替えは [`docs/features/auth.md`](docs/features/auth.md)。
iOS 実機のホーム画面追加・Push 受信は [`docs/manual-checklist.md`](docs/manual-checklist.md)。
