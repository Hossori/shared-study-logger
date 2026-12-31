import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { authRoutes } from "./routes/auth";
import { groupsRoutes } from "./routes/groups";
import { recordsRoutes } from "./routes/records";
import { usersRoutes } from "./routes/users";
import { pushRoutes } from "./routes/push";
import { notificationsRoutes } from "./routes/notifications";
import { adminNotificationsRoutes } from "./routes/admin-notifications";
import { dailyInputTopicsRoutes } from "./routes/daily-input-topics";
import { dailyInputsRoutes } from "./routes/daily-inputs";
import {
  adminGroupsRoutes,
  adminUsersRoutes,
} from "./routes/admin-directory";
import { HealthResponseSchema } from "@shared/schemas";
import { requireAuth, type AuthVariables } from "./middleware/requireAuth";
import { requireClientApiVersion } from "./middleware/requireClientApiVersion";
import { getPushSubscriptionsForUser } from "./lib/db";
import { jsonParsed } from "./lib/httpSchema";
import { sendPushNotification, type PushQueueMessage } from "./lib/push";
import { SECURITY_HEADERS } from "./lib/securityHeaders";
import {
  isPushQueueName,
  isDailyInputQueueName,
  processDailyInputSchedule,
  processDailyInputQueueBatch,
} from "./lib/dailyInputGeneration";

const app = new Hono<{ Bindings: Env; Variables: AuthVariables }>();

app.use("*", async (c, next) => {
  await next();
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    c.header(name, value);
  }
});

// API ルートの最初にクライアント API 版を検証する。
// 認証・Pushを含め、古いクライアントは他のミドルウェアやルートへ到達させない。
app.use("/api/*", requireClientApiVersion);

app.get("/api/", (c) =>
  jsonParsed(c, HealthResponseSchema, { name: "Cloudflare" }),
);

// 認証不要: GET /api/、POST /api/auth/login、GET /api/push/vapid-public-key。
// それ以外の /api/auth/*（logout, me, PATCH /me, PATCH /preferences, POST /password）と /api/push/subscribe、
// /api/users/*、/api/notifications、/api/admin/* は各ルートファイル内で
// requireAuth を個別に適用し、/api/groups 以下は丸ごと requireAuth 必須にする。
// /api/admin/* はさらに requireAdmin（USER は 403）。
// /api/daily-input/topics と /api/daily-inputs はログイン必須。他人の ID は各ハンドラで 404。
app.route("/api/auth", authRoutes);
app.route("/api/users", usersRoutes);
app.use("/api/groups/*", requireAuth);
app.route("/api/groups", groupsRoutes);
app.route("/api/groups", recordsRoutes);
app.route("/api/push", pushRoutes);
app.route("/api/notifications", notificationsRoutes);
app.use("/api/daily-input/topics", requireAuth);
app.use("/api/daily-input/topics/*", requireAuth);
app.route("/api/daily-input/topics", dailyInputTopicsRoutes);
app.use("/api/daily-inputs", requireAuth);
app.use("/api/daily-inputs/*", requireAuth);
app.route("/api/daily-inputs", dailyInputsRoutes);
app.route("/api/admin/users", adminUsersRoutes);
app.route("/api/admin/groups", adminGroupsRoutes);
app.route("/api/admin/notifications", adminNotificationsRoutes);

app.onError((err, c) => {
  if (err instanceof HTTPException) {
    return err.getResponse();
  }
  console.error(err);
  return c.json({ error: "internal_error" }, 500);
});

interface PushQueueDependencies {
	getPushSubscriptionsForUser: typeof getPushSubscriptionsForUser;
	sendPushNotification: typeof sendPushNotification;
}

const defaultPushQueueDependencies: PushQueueDependencies = {
	getPushSubscriptionsForUser,
	sendPushNotification,
};

export async function processPushQueueBatch(
	batch: MessageBatch<unknown>,
	env: Env,
	dependencies: PushQueueDependencies = defaultPushQueueDependencies,
): Promise<void> {
	// `push-notifications` Queueのコンシューマ処理。
	// バッチ内の各メッセージ(受信ユーザー1人分)についてpush_subscriptionsを取得し、
	// lib/push.tsで送信する。成功・失効済み購読(410/404)はackし、それ以外の
	// 一時失敗はretryしてCloudflare Queuesの再試行・DLQ設定に委ねる。
	for (const message of batch.messages) {
		let shouldRetry = false;

		try {
			const { userId, notification } = message.body as PushQueueMessage;
			const subscriptions = await dependencies.getPushSubscriptionsForUser(
				env.DB,
				userId,
			);

			const results = await Promise.allSettled(
				subscriptions.map((subscription) =>
					dependencies.sendPushNotification(env, subscription, notification),
				),
			);

			for (const result of results) {
				if (result.status === "rejected") {
					console.error("Failed to send push notification", result.reason);
					shouldRetry = true;
				} else if (
					!result.value.ok &&
					(!result.value.removed ||
						(result.value.status !== 410 && result.value.status !== 404))
				) {
					console.error(
						`Push notification failed with status ${result.value.status} for subscription ${result.value.subscriptionId}`,
					);
					shouldRetry = true;
				}
			}
		} catch (error) {
			console.error("Failed to process push queue message", error);
			shouldRetry = true;
		}

		if (shouldRetry) {
			message.retry();
		} else {
			message.ack();
		}
	}
}

export async function processQueueBatch(
	batch: MessageBatch<unknown>,
	env: Env,
): Promise<void> {
	if (isPushQueueName(batch.queue)) {
		await processPushQueueBatch(batch, env);
		return;
	}
	if (isDailyInputQueueName(batch.queue)) {
		await processDailyInputQueueBatch(batch, env);
		return;
	}
	console.error("Unknown queue", batch.queue);
	for (const message of batch.messages) {
		message.retry();
	}
}

export default {
	fetch: app.fetch,
	queue: (batch, env) => processQueueBatch(batch, env),
	scheduled: (_controller, env) => processDailyInputSchedule(env),
} satisfies ExportedHandler<Env>;
