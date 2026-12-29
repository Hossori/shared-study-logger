import { beforeEach, describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import { Hono } from "hono";
import { requireAdmin } from "../../src/worker/middleware/requireAdmin";
import {
	requireAuth,
	type AuthVariables,
} from "../../src/worker/middleware/requireAuth";
import {
	LEGACY_PBKDF2_ITERATIONS,
	PBKDF2_ITERATIONS,
	hashPassword,
} from "../../src/worker/lib/auth";
import { loginAs, SEED, seedMinimalDb, workerFetch } from "./helpers";

describe("auth routes", () => {
	beforeEach(async () => {
		await seedMinimalDb();
	});

	it("API responses include security headers", async () => {
		const response = await workerFetch(new Request("http://example.com/api/"));
		expect(response.status).toBe(200);
		expect(response.headers.get("x-content-type-options")).toBe("nosniff");
		expect(response.headers.get("x-frame-options")).toBe("DENY");
		expect(response.headers.get("content-security-policy")).toContain(
			"frame-ancestors 'none'",
		);
	});

	it("current client can log in and retrieve the authenticated user", async () => {
		const { cookie, response: loginRes } = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);
		expect(loginRes.status).toBe(200);

		const meRes = await workerFetch(
			new Request("http://example.com/api/auth/me", {
				headers: { cookie },
			}),
		);
		expect(meRes.status).toBe(200);
		const body = (await meRes.json()) as {
			user: {
				email: string;
				displayName: string;
				role: string;
				timeInputMode: string;
			};
		};
		expect(body.user.email).toBe(SEED.admin.email);
		expect(body.user.displayName).toBe(SEED.admin.displayName);
		expect(body.user.role).toBe("ADMIN");
		expect(body.user.timeInputMode).toBe("default");
	});

	it("login and me return USER when role column uses DEFAULT", async () => {
		const { cookie, response: loginRes } = await loginAs(
			workerFetch,
			SEED.testUser.email,
			SEED.testUser.password,
		);
		expect(loginRes.status).toBe(200);
		const loginBody = (await loginRes.json()) as {
			user: { email: string; role: string };
		};
		expect(loginBody.user.email).toBe(SEED.testUser.email);
		expect(loginBody.user.role).toBe("USER");

		const dbRole = await env.DB.prepare("SELECT role FROM users WHERE id = ?")
			.bind(SEED.testUser.id)
			.first<{ role: string }>();
		expect(dbRole?.role).toBe("USER");

		const meRes = await workerFetch(
			new Request("http://example.com/api/auth/me", {
				headers: { cookie },
			}),
		);
		expect(meRes.status).toBe(200);
		const meBody = (await meRes.json()) as { user: { role: string } };
		expect(meBody.user.role).toBe("USER");
	});

	it("rejects invalid role values at the DB CHECK", async () => {
		await expect(
			env.DB.prepare("UPDATE users SET role = ? WHERE id = ?")
				.bind("SUPERUSER", SEED.testUser.id)
				.run(),
		).rejects.toThrow();
	});

	it("requireAdmin allows ADMIN and forbids USER", async () => {
		const app = new Hono<{ Bindings: Env; Variables: AuthVariables }>();
		app.get("/ping", requireAuth, requireAdmin, (c) => c.json({ ok: true }));

		const { cookie: adminCookie } = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);
		const adminRes = await app.fetch(
			new Request("http://example.com/ping", {
				headers: { cookie: adminCookie },
			}),
			env,
		);
		expect(adminRes.status).toBe(200);

		const { cookie: userCookie } = await loginAs(
			workerFetch,
			SEED.testUser.email,
			SEED.testUser.password,
		);
		const userRes = await app.fetch(
			new Request("http://example.com/ping", {
				headers: { cookie: userCookie },
			}),
			env,
		);
		expect(userRes.status).toBe(403);
		const body = (await userRes.json()) as { error: string };
		expect(body.error).toBe("forbidden");
	});

	it("login rehashes legacy password iterations", async () => {
		const salt = "00112233445566778899aabbccddeeff";
		const legacyHash = await hashPassword(
			SEED.testUser.password,
			salt,
			LEGACY_PBKDF2_ITERATIONS,
		);
		await env.DB.prepare(
			"UPDATE users SET password_hash = ?, password_salt = ?, password_iterations = ? WHERE id = ?",
		)
			.bind(
				legacyHash,
				salt,
				LEGACY_PBKDF2_ITERATIONS,
				SEED.testUser.id,
			)
			.run();

		const { response } = await loginAs(
			workerFetch,
			SEED.testUser.email,
			SEED.testUser.password,
		);
		expect(response.status).toBe(200);

		const row = await env.DB.prepare(
			"SELECT password_iterations FROM users WHERE id = ?",
		)
			.bind(SEED.testUser.id)
			.first<{ password_iterations: number }>();
		expect(row?.password_iterations).toBe(PBKDF2_ITERATIONS);
	});

	it("login rejects bad password", async () => {
		const response = await workerFetch(
			new Request("http://example.com/api/auth/login", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({
					email: SEED.admin.email,
					password: "wrong-password",
				}),
			}),
		);
		expect(response.status).toBe(401);
	});

	it("rejects session cookie when KV holds invalid JSON", async () => {
		const { cookie } = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);
		const token = cookie.replace(/^session=/, "");
		await env.SESSIONS.put(`session:${token}`, "{not-json", {
			expirationTtl: 3600,
		});

		const meRes = await workerFetch(
			new Request("http://example.com/api/auth/me", {
				headers: { cookie },
			}),
		);
		expect(meRes.status).toBe(401);
		const remaining = await env.SESSIONS.get(`session:${token}`);
		expect(remaining).toBeNull();
	});

	it("rejects session cookie when expiresAt is missing", async () => {
		const { cookie } = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);
		const token = cookie.replace(/^session=/, "");
		await env.SESSIONS.put(
			`session:${token}`,
			JSON.stringify({ userId: SEED.admin.id }),
			{ expirationTtl: 3600 },
		);

		const meRes = await workerFetch(
			new Request("http://example.com/api/auth/me", {
				headers: { cookie },
			}),
		);
		expect(meRes.status).toBe(401);
	});

	it("PATCH /api/auth/preferences updates timeInputMode", async () => {
		const { cookie } = await loginAs(
			workerFetch,
			SEED.testUser.email,
			SEED.testUser.password,
		);

		const patchRes = await workerFetch(
			new Request("http://example.com/api/auth/preferences", {
				method: "PATCH",
				headers: { cookie, "content-type": "application/json" },
				body: JSON.stringify({ timeInputMode: "analogClock" }),
			}),
		);
		expect(patchRes.status).toBe(200);
		const patchBody = (await patchRes.json()) as {
			user: { timeInputMode: string };
		};
		expect(patchBody.user.timeInputMode).toBe("analogClock");

		const meRes = await workerFetch(
			new Request("http://example.com/api/auth/me", {
				headers: { cookie },
			}),
		);
		const meBody = (await meRes.json()) as {
			user: { timeInputMode: string };
		};
		expect(meBody.user.timeInputMode).toBe("analogClock");

		const sameRes = await workerFetch(
			new Request("http://example.com/api/auth/preferences", {
				method: "PATCH",
				headers: { cookie, "content-type": "application/json" },
				body: JSON.stringify({ timeInputMode: "analogClock" }),
			}),
		);
		expect(sameRes.status).toBe(200);
	});

	it("PATCH /api/auth/preferences rejects invalid timeInputMode", async () => {
		const { cookie } = await loginAs(
			workerFetch,
			SEED.testUser.email,
			SEED.testUser.password,
		);

		const res = await workerFetch(
			new Request("http://example.com/api/auth/preferences", {
				method: "PATCH",
				headers: { cookie, "content-type": "application/json" },
				body: JSON.stringify({ timeInputMode: "wheel" }),
			}),
		);
		expect(res.status).toBe(400);
	});

	it("password change invalidates other sessions and keeps the current device", async () => {
		const first = await loginAs(
			workerFetch,
			SEED.testUser.email,
			SEED.testUser.password,
		);
		const second = await loginAs(
			workerFetch,
			SEED.testUser.email,
			SEED.testUser.password,
		);

		const changeRes = await workerFetch(
			new Request("http://example.com/api/auth/password", {
				method: "POST",
				headers: {
					cookie: first.cookie,
					"content-type": "application/json",
				},
				body: JSON.stringify({
					currentPassword: SEED.testUser.password,
					newPassword: "NewPass123!",
				}),
			}),
		);
		expect(changeRes.status).toBe(200);
		const rotatedCookie = changeRes.headers.get("set-cookie");
		expect(rotatedCookie).toMatch(/session=/);

		const oldFirstMe = await workerFetch(
			new Request("http://example.com/api/auth/me", {
				headers: { cookie: first.cookie },
			}),
		);
		expect(oldFirstMe.status).toBe(401);

		const otherDeviceMe = await workerFetch(
			new Request("http://example.com/api/auth/me", {
				headers: { cookie: second.cookie },
			}),
		);
		expect(otherDeviceMe.status).toBe(401);

		const currentMe = await workerFetch(
			new Request("http://example.com/api/auth/me", {
				headers: {
					cookie: rotatedCookie?.split(";")[0] ?? "",
				},
			}),
		);
		expect(currentMe.status).toBe(200);
	});

	it("logout clears session", async () => {
		const { cookie } = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);
		const logoutRes = await workerFetch(
			new Request("http://example.com/api/auth/logout", {
				method: "POST",
				headers: { cookie },
			}),
		);
		expect(logoutRes.status).toBe(200);

		const meRes = await workerFetch(
			new Request("http://example.com/api/auth/me", {
				headers: { cookie },
			}),
		);
		expect(meRes.status).toBe(401);
	});
});
