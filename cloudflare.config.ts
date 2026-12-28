import { bindings, defineConfig, triggers } from "cf/config";

/**
 * Worker デプロイ設定（Vite plugin v2 / `cf deploy`）。
 * D1 migration の `migrations_dir` は `wrangler.jsonc` のまま Wrangler で適用する。
 * バインド ID の正本は `wrangler.jsonc` と揃える。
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
					env: {
						DB: bindings.d1({
							name: "shared-study-logger-db-preview",
							id: "95d74ca6-3d93-4db0-8f6e-c808da94f516",
						}),
						SESSIONS: bindings.kv({
							id: "d3ec52361c2d4305b82010fad748b50e",
						}),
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
						VAPID_PUBLIC_KEY: bindings.secret(),
						VAPID_PRIVATE_KEY: bindings.secret(),
						VAPID_ADMIN_CONTACT: bindings.secret(),
					},
				},
			};
		}
	}
});