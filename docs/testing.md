# テスト

Vitest を主戦場、Playwright は薄いスモーク（≤8本）。地図は [architecture.md](architecture.md)。Zod フォーマットは [zod-schemas](../.agents/skills/zod-schemas/SKILL.md)。手動確認は [manual-checklist.md](manual-checklist.md)。

## 層

| 層 | ツール | 配置 | コマンド |
| -- | ------ | ---- | -------- |
| unit | Vitest (Node) | `tests/unit/**` | `pnpm test` |
| worker | `@cloudflare/vitest-plugin` | `tests/worker/**` | `pnpm test:worker` |
| e2e | Playwright | `e2e/**` | `pnpm test:e2e`（スモーク ≤8） |

```bash
pnpm test
pnpm test:watch
pnpm test:worker
pnpm test:e2e
pnpm playwright:install
pnpm run typecheck
pnpm lint
pnpm run format:check
pnpm run check:zod-deprecated
pnpm run check:d1-migrations
pnpm run check:path-casing
pnpm run openapi:check
```

## 自動化する範囲

- unit: 純関数・スキーマ・カーソル・日時変換・認証ハッシュ。デイリーインプット は JST 日付・06:00 前判定、文字数、生成 JSON の欠け、保存 200 / 2000 文字の末尾切り詰め、トピック 40 / 500
- worker: login / logout / me、記録 CRUD、非所属 403、Queue `send` の mock。デイリーインプット は認証、他人 404、上限 3、無効化時の削除範囲、既読・保存・保存解除、失敗時のみ再試行 enqueue、日次ロック（生成不要日含む）、部分保存と `generation_needs_retry`、Queue 再試行枯渇後の失敗フラグ、作成時 enqueue 失敗、00:00〜05:59 JST の前日正常完了ブロック、200 / 2000 文字保存とプロンプトの既存題名。Cron が未ロックトピックを載せること。AI と Queue は mock
- unit（デイリーインプット詳細）: 生成待ちのときだけ 2 秒ポーリング相当の間隔。再試行直後は `canRetry` が真でも待つ。ロック完了または失敗確定で止める。`tests/unit/dailyInputGenerationPoll.test.ts`。プロンプト文言は `tests/unit/dailyInputGeneration.test.ts`
- e2e: Cookie セッション前提のログイン、グループ、記録 CRUD、logout、未認証リダイレクト。ログイン後 `/daily-input` の空状態とトピック追加ダイアログ（「トピック名」「内容」）。送信して実 AI は呼ばない

`development` と e2e は Workers AI をバインドしないので、CI e2e は Cloudflare トークン不要。Push 実送信・購読 UI・PWA / Service Worker / iOS 実機・デイリーインプットの実推論は [manual-checklist.md](manual-checklist.md)。

## seed / Cookie

開発用アカウントは [README.md](../README.md)。Cookie 名は `session`（httpOnly）。同一オリジン。`Secure` の切り替えは [features/auth.md](features/auth.md)。

## Workers

- 設定: `cloudflare.config.ts`（`test` モード）+ `vitest.worker.config.ts`（`config: true`）
- マイグレーション: `readD1Migrations` → binding `TEST_MIGRATIONS` → `tests/worker/apply-migrations.ts` で `applyD1Migrations`
- ランタイム: `import { env, exports } from "cloudflare:workers"`。`applyD1Migrations` は `cloudflare:test`
- Queue は `env.PUSH_QUEUE.send` と `env.DAILY_INPUT_QUEUE.send` の呼び出し確認（mock）。Workers AI は mock。`test` モードは AI をバインドしない

実行の短記は [tests/worker/README.md](../tests/worker/README.md)。

## E2E（Playwright）

実行手順は [e2e/README.md](../e2e/README.md)。

- `webServer`: `vite --host 127.0.0.1`（`playwright.config.ts`）
- `serviceWorkers: "block"`（dev の vite-plugin-pwa SW が API を阻害するため）
- 待ちは locator / response。固定 `waitForTimeout` や `networkidle` に依存しない

## 安定して通す

- 時刻・乱数が必要なアサーションは固定値にする
- worker の DB 書き込みはテスト間で隔離する
- CI は ubuntu。Windows で `cf d1` が失敗する場合は WSL または CI を正とする
- 同じディレクトリに、拡張子を除いた名前の綴りが大文字小文字だけ違うファイルを置かない。Windows では同じモジュール名になるためエラーとなるが、Linux の `tsc` は通るという不整合が起きるため。左記は `pnpm run check:path-casing` で落とす

## 変更時

1. 純関数 → `tests/unit` → `pnpm test`
2. API → `pnpm test:worker`
3. 画面 → `pnpm test:e2e`
4. 下表のゲート

## コミット前ゲート

コード変更をコミットする前に、次をすべて成功させる。

| コマンド | 目的 |
| -------- | ---- |
| `pnpm test` | Vitest unit |
| `pnpm test:e2e` | Playwright スモーク（seed / `.dev.vars` / 初回は `pnpm playwright:install`） |
| `pnpm lint` | ESLint |
| `pnpm run format:check` | Prettier と Tailwind クラス順序 |
| `pnpm run check:zod-deprecated` | Zod の文字列フォーマット API |
| `pnpm run check:d1-migrations` | D1: CASCADE 親 DROP の子退避漏れ |
| `pnpm run check:path-casing` | 同一ディレクトリで、拡張子を除いた名前が大文字小文字だけ違うファイル |
| `pnpm openapi:check` | Orval 再生成で `shared/generated/api.zod.ts` が変わらないこと。`info.version` とヘッダ pattern がクライアント API 版と一致すること（失敗時は `pnpm openapi:generate`） |
| `pnpm run typecheck` | `tsc -b` |

CI の Quality job は上記に加え `pnpm audit --prod --audit-level high` を実行する。本番依存に high 以上の既知脆弱性がある場合は失敗する。

`develop` への変更は PR 経由とし、`Quality` / `Unit tests` / `Worker tests` / `E2E smoke` の成功を必須にする。`Deploy preview` と `Release production` は条件付きのため必須にしない。ruleset の bypass は付けない。

Dependabot の version updates と security updates は、既定ブランチの `develop` を対象にする。`.github/dependabot.yml` は既定ブランチから読まれる。`main` へは `develop` からの PR だけを入れる。

- 画面契約（UI・アクセシブルネーム・ルーティング・記録 CRUD）に触れる変更では `pnpm test:e2e` を含める
- API / Worker 契約の変更では `pnpm test:worker` を含める
- ドキュメントのみなどコードに影響しない変更は省略可。判断に迷う場合は実行する
