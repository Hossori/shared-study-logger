import { beforeEach, describe, expect, it } from "vitest";
import { loginAs, SEED, seedMinimalDb, workerFetch } from "./helpers";

describe("push routes", () => {
	beforeEach(async () => {
		await seedMinimalDb();
	});

	it("rejects non-https push subscription endpoints", async () => {
		const { cookie } = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);

		const response = await workerFetch(
			new Request("http://example.com/api/push/subscribe", {
				method: "POST",
				headers: {
					cookie,
					"content-type": "application/json",
				},
				body: JSON.stringify({
					endpoint: "http://push.example.test/subscribe",
					keys: { p256dh: "key", auth: "auth" },
				}),
			}),
		);

		expect(response.status).toBe(400);
		const body = (await response.json()) as { error: string };
		expect(body.error).toBe("invalid_request");
	});

	it("accepts unsubscribe for endpoints that subscribe would reject", async () => {
		const { cookie } = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);

		for (const endpoint of [
			"http://push.example.test/legacy",
			`https://push.example.test/${"a".repeat(2100)}`,
		]) {
			const response = await workerFetch(
				new Request("http://example.com/api/push/subscribe", {
					method: "DELETE",
					headers: {
						cookie,
						"content-type": "application/json",
					},
					body: JSON.stringify({ endpoint }),
				}),
			);

			expect(response.status).toBe(200);
		}
	});

	it("rejects subscribe endpoints longer than 2048 characters", async () => {
		const { cookie } = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);

		const response = await workerFetch(
			new Request("http://example.com/api/push/subscribe", {
				method: "POST",
				headers: {
					cookie,
					"content-type": "application/json",
				},
				body: JSON.stringify({
					endpoint: `https://push.example.test/${"a".repeat(2100)}`,
					keys: { p256dh: "key", auth: "auth" },
				}),
			}),
		);

		expect(response.status).toBe(400);
	});

	it("rejects subscribe endpoints outside known push services", async () => {
		const { cookie } = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);

		const response = await workerFetch(
			new Request("http://example.com/api/push/subscribe", {
				method: "POST",
				headers: {
					cookie,
					"content-type": "application/json",
				},
				body: JSON.stringify({
					endpoint: "https://push.example.test/subscribe",
					keys: { p256dh: "key", auth: "auth" },
				}),
			}),
		);

		expect(response.status).toBe(400);
	});

	it("does not reassign another user's push endpoint", async () => {
		const admin = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);
		const user = await loginAs(
			workerFetch,
			SEED.testUser.email,
			SEED.testUser.password,
		);
		const endpoint = "https://fcm.googleapis.com/fcm/send/shared-endpoint";

		const adminSub = await workerFetch(
			new Request("http://example.com/api/push/subscribe", {
				method: "POST",
				headers: {
					cookie: admin.cookie,
					"content-type": "application/json",
				},
				body: JSON.stringify({
					endpoint,
					keys: { p256dh: "admin-key", auth: "admin-auth" },
				}),
			}),
		);
		expect(adminSub.status).toBe(200);

		const hijack = await workerFetch(
			new Request("http://example.com/api/push/subscribe", {
				method: "POST",
				headers: {
					cookie: user.cookie,
					"content-type": "application/json",
				},
				body: JSON.stringify({
					endpoint,
					keys: { p256dh: "user-key", auth: "user-auth" },
				}),
			}),
		);
		expect(hijack.status).toBe(409);
		const body = (await hijack.json()) as { error: string };
		expect(body.error).toBe("endpoint_taken");
	});
});
