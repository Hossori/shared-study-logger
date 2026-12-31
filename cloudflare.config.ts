import { bindings, defineConfig, triggers } from "cf/config";

/**
 * Worker デプロイ設定（Vite plugin v2 / `cf deploy`）。
 * バインド ID の正本はこのファイル。D1 マイグレーションは `cf d1` で適用する。
 *
 * Workers AI にローカル模擬は無く、バインドすると remote 接続が必須になる。
 * `development`（`pnpm dev` / e2e）と `test` では AI を付けず、資格情報なしで起動できるようにする。
 * ローカルで実推論するときは Cloudflare 資格情報がある状態で AI を使う。
 */
export default defineConfig((ctx) => {
	switch (ctx.mode) {
		case "preview": {
			return {
				worker: {
					name: "shared-study-logger-preview",
					compatibilityDate: "2025-10-08",
					compatibilityFlags: ["nodejs_compat"],
					entrypoint: "./src/worker/index.ts",
					workersDev: true,
					previewUrls: true,
					observability: {
						enabled: true,
					},
					assets: {
						notFoundHandling: "single-page-application",
					},
					triggers: [
						triggers.queue({
							deadLetterQueue: "daily-input-preview-dlq",
							maxBatchSize: 1,
							maxBatchTimeout: 5,
							maxRetries: 3,
							name: "daily-input-preview",
						}),
					],
					env: {
						DB: bindings.d1({
							name: "shared-study-logger-db-preview",
							id: "95d74ca6-3d93-4db0-8f6e-c808da94f516",
						}),
						SESSIONS: bindings.kv({
							id: "d3ec52361c2d4305b82010fad748b50e",
						}),
						AI: bindings.ai(),
						DAILY_INPUT_QUEUE: bindings.queue({
							name: "daily-input-preview",
						}),
						DAILY_INPUT_MODEL: bindings.text("@cf/google/gemma-4-26b-a4b-it"),
						VAPID_PUBLIC_KEY: bindings.secret(),
						VAPID_PRIVATE_KEY: bindings.secret(),
						VAPID_ADMIN_CONTACT: bindings.secret(),
					},
				},
			};
		}
		case "test": {
			return {
				worker: {
					name: "shared-study-logger-test",
					compatibilityDate: "2025-10-08",
					compatibilityFlags: ["nodejs_compat"],
					entrypoint: "./src/worker/index.ts",
					triggers: [
						triggers.queue({
							maxBatchSize: 10,
							maxBatchTimeout: 1,
							maxRetries: 0,
							name: "push-notifications-test",
						}),
						triggers.queue({
							maxBatchSize: 1,
							maxBatchTimeout: 1,
							maxRetries: 0,
							name: "daily-input-test",
						}),
					],
					env: {
						DB: bindings.d1({
							name: "shared-study-logger-db",
							id: "00000000-0000-4000-8000-000000000099",
						}),
						SESSIONS: bindings.kv({
							id: "00000000-0000-4000-8000-000000000098",
						}),
						PUSH_QUEUE: bindings.queue({
							name: "push-notifications-test",
						}),
						DAILY_INPUT_QUEUE: bindings.queue({
							name: "daily-input-test",
						}),
						DAILY_INPUT_MODEL: bindings.text("@cf/google/gemma-4-26b-a4b-it"),
						VAPID_PUBLIC_KEY: bindings.secret(),
						VAPID_PRIVATE_KEY: bindings.secret(),
						VAPID_ADMIN_CONTACT: bindings.secret(),
					},
				},
			};
		}
		case "development": {
			return {
				worker: {
					name: "shared-study-logger",
					compatibilityDate: "2025-10-08",
					compatibilityFlags: ["nodejs_compat"],
					entrypoint: "./src/worker/index.ts",
					observability: {
						enabled: true,
					},
					assets: {
						notFoundHandling: "single-page-application",
					},
					triggers: [
						triggers.queue({
							deadLetterQueue: "push-notifications-dlq",
							maxBatchSize: 10,
							maxBatchTimeout: 5,
							maxRetries: 3,
							name: "push-notifications",
						}),
						triggers.queue({
							deadLetterQueue: "daily-input-dlq",
							maxBatchSize: 1,
							maxBatchTimeout: 5,
							maxRetries: 3,
							name: "daily-input",
						}),
					],
					env: {
						DB: bindings.d1({
							name: "shared-study-logger-db",
							id: "de455ad0-4b51-491f-aaab-92e456e0ed37",
						}),
						SESSIONS: bindings.kv({
							id: "866cf1c34dda41199499692e4252bb6e",
						}),
						PUSH_QUEUE: bindings.queue({
							name: "push-notifications",
						}),
						DAILY_INPUT_QUEUE: bindings.queue({
							name: "daily-input",
						}),
						DAILY_INPUT_MODEL: bindings.text("@cf/google/gemma-4-26b-a4b-it"),
						VAPID_PUBLIC_KEY: bindings.secret(),
						VAPID_PRIVATE_KEY: bindings.secret(),
						VAPID_ADMIN_CONTACT: bindings.secret(),
					},
				},
			};
		}
		default: {
			return {
				worker: {
					name: "shared-study-logger",
					compatibilityDate: "2025-10-08",
					compatibilityFlags: ["nodejs_compat"],
					entrypoint: "./src/worker/index.ts",
					observability: {
						enabled: true,
					},
					assets: {
						notFoundHandling: "single-page-application",
					},
					triggers: [
						triggers.queue({
							deadLetterQueue: "push-notifications-dlq",
							maxBatchSize: 10,
							maxBatchTimeout: 5,
							maxRetries: 3,
							name: "push-notifications",
						}),
						triggers.queue({
							deadLetterQueue: "daily-input-dlq",
							maxBatchSize: 1,
							maxBatchTimeout: 5,
							maxRetries: 3,
							name: "daily-input",
						}),
						triggers.scheduled({ schedule: "0 21 * * *" }),
					],
					env: {
						DB: bindings.d1({
							name: "shared-study-logger-db",
							id: "de455ad0-4b51-491f-aaab-92e456e0ed37",
						}),
						SESSIONS: bindings.kv({
							id: "866cf1c34dda41199499692e4252bb6e",
						}),
						AI: bindings.ai({
							dev: { remote: true },
						}),
						PUSH_QUEUE: bindings.queue({
							name: "push-notifications",
						}),
						DAILY_INPUT_QUEUE: bindings.queue({
							name: "daily-input",
						}),
						DAILY_INPUT_MODEL: bindings.text("@cf/google/gemma-4-26b-a4b-it"),
						VAPID_PUBLIC_KEY: bindings.secret(),
						VAPID_PRIVATE_KEY: bindings.secret(),
						VAPID_ADMIN_CONTACT: bindings.secret(),
					},
				},
			};
		}
	}
});
