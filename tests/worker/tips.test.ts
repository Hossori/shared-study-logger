import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "cloudflare:workers";
import { formatJstDate } from "@shared/tips";
import {
	processDailyTipsSchedule,
	processTipsQueueBatch,
} from "../../src/worker/lib/tipsGeneration";
import { loginAs, SEED, seedMinimalDb, workerFetch } from "./helpers";

const VALID_TIPS_JSON = JSON.stringify({
	tips: [
		{ title: "分散学習", body: "同じ内容を日を分けて復習すると定着しやすい。" },
		{ title: "想起練習", body: "見ずに思い出す練習は再読より記憶に残る。" },
		{ title: "睡眠", body: "学習後の睡眠は記憶の整理を助ける。" },
	],
});

function jstToday(): string {
	const value = formatJstDate(new Date());
	if (!value) {
		throw new Error("jst date");
	}
	return value;
}

async function loginUser() {
	return loginAs(workerFetch, SEED.testUser.email, SEED.testUser.password);
}

async function loginAdmin() {
	return loginAs(workerFetch, SEED.admin.email, SEED.admin.password);
}

function jsonHeaders(cookie: string): HeadersInit {
	return { cookie, "content-type": "application/json" };
}

async function createPrompt(
	cookie: string,
	title: string,
	prompt: string,
): Promise<{ id: string; title: string }> {
	const response = await workerFetch(
		new Request("http://example.com/api/tip-prompts", {
			method: "POST",
			headers: jsonHeaders(cookie),
			body: JSON.stringify({ title, prompt }),
		}),
	);
	expect(response.status).toBe(201);
	const body = (await response.json()) as {
		prompt: { id: string; title: string };
	};
	return body.prompt;
}

async function insertTip(input: {
	id: string;
	userId: string;
	promptId: string;
	title: string;
	body: string;
	status: "unread" | "read" | "saved";
	readAt?: string | null;
	savedAt?: string | null;
	createdAt?: string;
}): Promise<void> {
	await env.DB.prepare(
		`INSERT INTO daily_tips
      (id, user_id, prompt_id, title, body, status, read_at, saved_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
	)
		.bind(
			input.id,
			input.userId,
			input.promptId,
			input.title,
			input.body,
			input.status,
			input.readAt ?? null,
			input.savedAt ?? null,
			input.createdAt ?? "2026-12-29T00:00:00.000Z",
		)
		.run();
}

function mockTipsQueueSend() {
	return vi
		.spyOn(env.TIPS_QUEUE, "send")
		.mockResolvedValue(undefined as unknown as QueueSendResponse);
}

function mockTipsAi(content: string | null) {
	const run = vi.fn().mockResolvedValue({
		choices: [{ message: { content, reasoning_content: "secret" } }],
	});
	Object.assign(env, { AI: { run } });
	return run;
}

async function consumeTipsMessage(body: unknown): Promise<{
	ack: ReturnType<typeof vi.fn>;
	retry: ReturnType<typeof vi.fn>;
}> {
	const ack = vi.fn();
	const retry = vi.fn();
	await processTipsQueueBatch(
		{
			messages: [
				{
					id: "tips-message-id",
					timestamp: new Date("2026-12-29T00:00:00.000Z"),
					attempts: 1,
					body,
					ack,
					retry,
				},
			],
			queue: "daily-tips-test",
			metadata: { metrics: { backlogCount: 0, backlogBytes: 0 } },
			retryAll: vi.fn(),
			ackAll: vi.fn(),
		},
		env,
	);
	return { ack, retry };
}

describe("daily tips routes and jobs", () => {
	beforeEach(async () => {
		await seedMinimalDb();
		await env.DB.batch([
			env.DB.prepare("DELETE FROM tip_generation_locks"),
			env.DB.prepare("DELETE FROM daily_tips"),
			env.DB.prepare("DELETE FROM tip_prompts"),
		]);
		mockTipsQueueSend();
		vi.spyOn(env.PUSH_QUEUE, "send").mockResolvedValue(
			undefined as unknown as QueueSendResponse,
		);
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("rejects unauthenticated tip prompt and tips access with 401", async () => {
		const promptsRes = await workerFetch(
			new Request("http://example.com/api/tip-prompts"),
		);
		expect(promptsRes.status).toBe(401);

		const tipsRes = await workerFetch(
			new Request("http://example.com/api/tips?status=unread"),
		);
		expect(tipsRes.status).toBe(401);
	});

	it("returns 404 for another user's prompt and tip", async () => {
		const owner = await loginUser();
		const other = await loginAdmin();
		const prompt = await createPrompt(owner.cookie, "英語", "単語の覚え方");
		const tipId = "00000000-0000-4000-b000-000000000001";
		await insertTip({
			id: tipId,
			userId: SEED.testUser.id,
			promptId: prompt.id,
			title: "既存",
			body: "本文",
			status: "unread",
		});

		const patchRes = await workerFetch(
			new Request(`http://example.com/api/tip-prompts/${prompt.id}`, {
				method: "PATCH",
				headers: jsonHeaders(other.cookie),
				body: JSON.stringify({ title: "乗っ取り" }),
			}),
		);
		expect(patchRes.status).toBe(404);

		const retryRes = await workerFetch(
			new Request(`http://example.com/api/tip-prompts/${prompt.id}/retry`, {
				method: "POST",
				headers: { cookie: other.cookie },
			}),
		);
		expect(retryRes.status).toBe(404);

		const readRes = await workerFetch(
			new Request(`http://example.com/api/tips/${tipId}/read`, {
				method: "POST",
				headers: { cookie: other.cookie },
			}),
		);
		expect(readRes.status).toBe(404);
	});

	it("rejects a fourth enabled prompt and allows create after disable", async () => {
		const { cookie } = await loginUser();
		const first = await createPrompt(cookie, "一", "本文1");
		await createPrompt(cookie, "二", "本文2");
		await createPrompt(cookie, "三", "本文3");

		const fourth = await workerFetch(
			new Request("http://example.com/api/tip-prompts", {
				method: "POST",
				headers: jsonHeaders(cookie),
				body: JSON.stringify({ title: "四", prompt: "本文4" }),
			}),
		);
		expect(fourth.status).toBe(409);
		await expect(fourth.json()).resolves.toMatchObject({
			error: "prompt_limit_reached",
		});

		const disableRes = await workerFetch(
			new Request(`http://example.com/api/tip-prompts/${first.id}`, {
				method: "DELETE",
				headers: { cookie },
			}),
		);
		expect(disableRes.status).toBe(200);

		const retryCreate = await workerFetch(
			new Request("http://example.com/api/tip-prompts", {
				method: "POST",
				headers: jsonHeaders(cookie),
				body: JSON.stringify({ title: "四", prompt: "本文4" }),
			}),
		);
		expect(retryCreate.status).toBe(201);
	});

	it("disables a prompt and deletes unread plus in-window read tips only", async () => {
		const { cookie } = await loginUser();
		const prompt = await createPrompt(cookie, "数学", "証明のコツ");
		const unreadId = "00000000-0000-4000-b000-000000000011";
		const recentReadId = "00000000-0000-4000-b000-000000000012";
		const expiredReadId = "00000000-0000-4000-b000-000000000013";
		const savedId = "00000000-0000-4000-b000-000000000014";
		const recent = new Date().toISOString();
		const expired = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();

		await insertTip({
			id: unreadId,
			userId: SEED.testUser.id,
			promptId: prompt.id,
			title: "未読",
			body: "未読本文",
			status: "unread",
		});
		await insertTip({
			id: recentReadId,
			userId: SEED.testUser.id,
			promptId: prompt.id,
			title: "期限内既読",
			body: "既読本文",
			status: "read",
			readAt: recent,
		});
		await insertTip({
			id: expiredReadId,
			userId: SEED.testUser.id,
			promptId: prompt.id,
			title: "期限切れ既読",
			body: "古い既読",
			status: "read",
			readAt: expired,
		});
		await insertTip({
			id: savedId,
			userId: SEED.testUser.id,
			promptId: prompt.id,
			title: "保存済み",
			body: "保存本文",
			status: "saved",
			readAt: recent,
			savedAt: recent,
		});

		const disableRes = await workerFetch(
			new Request(`http://example.com/api/tip-prompts/${prompt.id}`, {
				method: "DELETE",
				headers: { cookie },
			}),
		);
		expect(disableRes.status).toBe(200);

		const remaining = await env.DB.prepare(
			`SELECT id, status FROM daily_tips WHERE prompt_id = ? ORDER BY id`,
		)
			.bind(prompt.id)
			.all<{ id: string; status: string }>();
		expect(remaining.results).toEqual([
			{ id: expiredReadId, status: "read" },
			{ id: savedId, status: "saved" },
		]);

		const enabled = await env.DB.prepare(
			`SELECT enabled FROM tip_prompts WHERE id = ?`,
		)
			.bind(prompt.id)
			.first<{ enabled: number }>();
		expect(Number(enabled?.enabled)).toBe(0);
	});

	it("marks read, save, and unsave with a fresh archive window", async () => {
		const { cookie } = await loginUser();
		const prompt = await createPrompt(cookie, "国語", "読解");
		const tipId = "00000000-0000-4000-b000-000000000021";
		await insertTip({
			id: tipId,
			userId: SEED.testUser.id,
			promptId: prompt.id,
			title: "段落",
			body: "要点を先に掴む。",
			status: "unread",
		});

		const readRes = await workerFetch(
			new Request(`http://example.com/api/tips/${tipId}/read`, {
				method: "POST",
				headers: { cookie },
			}),
		);
		expect(readRes.status).toBe(200);
		const readBody = (await readRes.json()) as {
			tip: { status: string; readAt: string | null };
		};
		expect(readBody.tip.status).toBe("read");
		expect(readBody.tip.readAt).toBeTruthy();

		const saveRes = await workerFetch(
			new Request(`http://example.com/api/tips/${tipId}/save`, {
				method: "POST",
				headers: { cookie },
			}),
		);
		expect(saveRes.status).toBe(200);
		const saveBody = (await saveRes.json()) as {
			tip: { status: string; savedAt: string | null };
		};
		expect(saveBody.tip.status).toBe("saved");
		expect(saveBody.tip.savedAt).toBeTruthy();

		const unsaveRes = await workerFetch(
			new Request(`http://example.com/api/tips/${tipId}/unsave`, {
				method: "POST",
				headers: { cookie },
			}),
		);
		expect(unsaveRes.status).toBe(200);
		const unsaveBody = (await unsaveRes.json()) as {
			tip: { status: string; savedAt: string | null; readAt: string | null };
		};
		expect(unsaveBody.tip.status).toBe("read");
		expect(unsaveBody.tip.savedAt).toBeNull();
		expect(unsaveBody.tip.readAt).toBeTruthy();
		expect(unsaveBody.tip.readAt).not.toBe(readBody.tip.readAt);
	});

	it("enqueues generation on create and retry", async () => {
		const send = mockTipsQueueSend();
		const { cookie } = await loginUser();
		const prompt = await createPrompt(cookie, "理科", "実験の見方");
		expect(send).toHaveBeenCalled();
		const createdMessage = send.mock.calls[0]?.[0] as {
			promptId: string;
			userId: string;
			jstDate: string;
		};
		expect(createdMessage).toMatchObject({
			promptId: prompt.id,
			userId: SEED.testUser.id,
			jstDate: jstToday(),
		});

		send.mockClear();
		const retryRes = await workerFetch(
			new Request(`http://example.com/api/tip-prompts/${prompt.id}/retry`, {
				method: "POST",
				headers: { cookie },
			}),
		);
		expect(retryRes.status).toBe(200);
		expect(send).toHaveBeenCalledOnce();
	});

	it("saves three tips, locks the day, and enqueues one push", async () => {
		const { cookie } = await loginUser();
		const prompt = await createPrompt(cookie, "歴史", "年号の覚え方");
		const run = mockTipsAi(VALID_TIPS_JSON);
		const pushSend = vi.spyOn(env.PUSH_QUEUE, "send");

		const { ack, retry } = await consumeTipsMessage({
			promptId: prompt.id,
			userId: SEED.testUser.id,
			jstDate: jstToday(),
		});
		expect(ack).toHaveBeenCalledOnce();
		expect(retry).not.toHaveBeenCalled();
		expect(run).toHaveBeenCalledOnce();
		expect(run.mock.calls[0]?.[1]).toMatchObject({
			max_tokens: 800,
			chat_template_kwargs: { enable_thinking: false },
		});

		const unreadRes = await workerFetch(
			new Request("http://example.com/api/tips?status=unread", {
				headers: { cookie },
			}),
		);
		const unreadBody = (await unreadRes.json()) as {
			tips: Array<{ title: string }>;
		};
		expect(unreadBody.tips).toHaveLength(3);

		const lock = await env.DB.prepare(
			`SELECT prompt_id FROM tip_generation_locks WHERE prompt_id = ? AND jst_date = ?`,
		)
			.bind(prompt.id, jstToday())
			.first<{ prompt_id: string }>();
		expect(lock?.prompt_id).toBe(prompt.id);

		expect(pushSend).toHaveBeenCalledOnce();
		expect(pushSend.mock.calls[0]?.[0]).toMatchObject({
			userId: SEED.testUser.id,
			notification: {
				title: "今日の tips",
				body: "歴史",
				tag: `daily-tips:${prompt.id}:${jstToday()}`,
				data: { url: "/tips" },
			},
		});

		run.mockClear();
		const second = await consumeTipsMessage({
			promptId: prompt.id,
			userId: SEED.testUser.id,
			jstDate: jstToday(),
		});
		expect(second.ack).toHaveBeenCalledOnce();
		expect(run).not.toHaveBeenCalled();
	});

	it("saves only valid unique tips and does not lock when short", async () => {
		const { cookie } = await loginUser();
		const prompt = await createPrompt(cookie, "英語", "熟語");
		await insertTip({
			id: "00000000-0000-4000-b000-000000000031",
			userId: SEED.testUser.id,
			promptId: prompt.id,
			title: "分散学習",
			body: "既存の本文",
			status: "unread",
		});
		mockTipsAi(
			JSON.stringify({
				tips: [
					{ title: "分散学習", body: "重複する題名なので捨てる。" },
					{
						title: "音読",
						body: "声に出すと発音と意味が結びつきやすい。",
					},
					{ title: "長すぎる題名".repeat(10), body: "上限超過は捨てる。" },
				],
			}),
		);

		const { ack } = await consumeTipsMessage({
			promptId: prompt.id,
			userId: SEED.testUser.id,
			jstDate: jstToday(),
		});
		expect(ack).toHaveBeenCalledOnce();

		const unread = await env.DB.prepare(
			`SELECT title FROM daily_tips WHERE prompt_id = ? AND status = 'unread' ORDER BY title`,
		)
			.bind(prompt.id)
			.all<{ title: string }>();
		expect(unread.results?.map((row) => row.title)).toEqual(["分散学習", "音読"]);

		const lock = await env.DB.prepare(
			`SELECT prompt_id FROM tip_generation_locks WHERE prompt_id = ?`,
		)
			.bind(prompt.id)
			.first();
		expect(lock).toBeNull();
	});

	it("purges expired read tips and enqueues cron generation", async () => {
		const { cookie } = await loginUser();
		const prompt = await createPrompt(cookie, "地理", "地図");
		const expiredId = "00000000-0000-4000-b000-000000000041";
		await insertTip({
			id: expiredId,
			userId: SEED.testUser.id,
			promptId: prompt.id,
			title: "古い既読",
			body: "削除対象",
			status: "read",
			readAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString(),
		});

		const sendBatch = vi
			.spyOn(env.TIPS_QUEUE, "sendBatch")
			.mockResolvedValue(undefined as unknown as QueueSendBatchResponse);

		await processDailyTipsSchedule(env);

		const expired = await env.DB.prepare(
			`SELECT id FROM daily_tips WHERE id = ?`,
		)
			.bind(expiredId)
			.first();
		expect(expired).toBeNull();
		expect(sendBatch).toHaveBeenCalledOnce();
		const batch = sendBatch.mock.calls[0]?.[0] as Array<{
			body: { promptId: string; userId: string; jstDate: string };
		}>;
		expect(batch).toEqual(
			expect.arrayContaining([
				{
					body: {
						promptId: prompt.id,
						userId: SEED.testUser.id,
						jstDate: jstToday(),
					},
				},
			]),
		);
	});
});
