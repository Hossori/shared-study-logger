import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "cloudflare:workers";
import { formatJstDate } from "@shared/daily-input";
import {
	DAILY_INPUT_QUEUE_MAX_RETRIES,
	processDailyInputSchedule,
	processDailyInputQueueBatch,
} from "../../src/worker/lib/dailyInputGeneration";
import {
	countGraphemeClusters,
	DAILY_INPUT_STORED_BODY_MAX_GRAPHEMES,
	DAILY_INPUT_STORED_TITLE_MAX_GRAPHEMES,
	offsetJstDate,
} from "@shared/daily-input";
import * as dailyInputDb from "../../src/worker/lib/dailyInputDb";
import {
	organizeTopicForDaily,
	processDailyInputOrganization,
	shouldSkipDailyOrganizationForTopic,
} from "../../src/worker/lib/dailyInputOrganization";
import { loginAs, SEED, seedMinimalDb, workerFetch } from "./helpers";

const VALID_INPUTS_JSON = JSON.stringify({
	inputs: [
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

function jstOffsetDays(days: number): string {
	const instant = new Date();
	instant.setUTCDate(instant.getUTCDate() + days);
	const value = formatJstDate(instant);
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

async function createTopic(
	cookie: string,
	title: string,
	topicContent: string,
): Promise<{ id: string; title: string }> {
	const response = await workerFetch(
		new Request("http://example.com/api/daily-input/topics", {
			method: "POST",
			headers: jsonHeaders(cookie),
			body: JSON.stringify({ title, content: topicContent }),
		}),
	);
	expect(response.status).toBe(201);
	const body = (await response.json()) as {
		topic: { id: string; title: string };
	};
	return body.topic;
}

async function markTopicGenerationNeedsRetry(topicId: string): Promise<void> {
	await env.DB.prepare(
		`UPDATE daily_input_topics SET generation_needs_retry = 1 WHERE id = ?`,
	)
		.bind(topicId)
		.run();
}

/** create の enqueue のみで Queue を消費しないテスト向け。 */
async function clearTopicGenerationInProgress(topicId: string): Promise<void> {
	await env.DB.prepare(
		`UPDATE daily_input_topics SET generation_in_progress = 0 WHERE id = ?`,
	)
		.bind(topicId)
		.run();
}

async function insertGenerationLock(topicId: string, jstDate: string): Promise<void> {
	await env.DB.prepare(
		`INSERT INTO daily_input_generation_locks (topic_id, jst_date, created_at)
     VALUES (?, ?, ?)`,
	)
		.bind(topicId, jstDate, "2026-12-28T00:00:00.000Z")
		.run();
}

async function insertInput(input: {
	id: string;
	userId: string;
	topicId: string;
	title: string;
	body: string;
	status: "unread" | "read" | "archived" | "saved";
	readAt?: string | null;
	savedAt?: string | null;
	archivedAt?: string | null;
	topicDetailVisible?: number;
	createdAt?: string;
}): Promise<void> {
	await env.DB.prepare(
		`INSERT INTO daily_inputs
      (id, user_id, topic_id, title, body, status, read_at, saved_at, archived_at, topic_detail_visible, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
	)
		.bind(
			input.id,
			input.userId,
			input.topicId,
			input.title,
			input.body,
			input.status,
			input.readAt ?? null,
			input.savedAt ?? null,
			input.archivedAt ?? null,
			input.topicDetailVisible ??
				(input.status === "archived" || input.status === "saved"
					? input.status === "archived"
						? 0
						: 1
					: 1),
			input.createdAt ?? "2026-12-29T00:00:00.000Z",
		)
		.run();
}

function mockDailyInputQueueSend() {
	return vi
		.spyOn(env.DAILY_INPUT_QUEUE, "send")
		.mockResolvedValue(undefined as unknown as QueueSendResponse);
}

function mockDailyInputAi(content: string | null) {
	const run = vi.fn().mockResolvedValue({
		choices: [{ message: { content, reasoning_content: "secret" } }],
	});
	Object.assign(env, { AI: { run } });
	return run;
}

function dailyInputQueueBody(input: {
	topicId: string;
	userId: string;
	jstDate: string;
	fromDailySchedule?: boolean;
}) {
	const body = { ...input };
	if (body.fromDailySchedule) {
		body.fromDailySchedule = true;
	}
	return body;
}

async function consumeDailyInputMessage(
	body: unknown,
	attempts = 1,
): Promise<{
	ack: ReturnType<typeof vi.fn>;
	retry: ReturnType<typeof vi.fn>;
}> {
	const ack = vi.fn();
	const retry = vi.fn();
	await processDailyInputQueueBatch(
		{
			messages: [
				{
					id: "daily-input-message-id",
					timestamp: new Date("2026-12-29T00:00:00.000Z"),
					attempts,
					body,
					ack,
					retry,
				},
			],
			queue: "daily-input-test",
			metadata: { metrics: { backlogCount: 0, backlogBytes: 0 } },
			retryAll: vi.fn(),
			ackAll: vi.fn(),
		},
		env,
	);
	return { ack, retry };
}

function repeatGrapheme(character: string, count: number): string {
	return character.repeat(count);
}

describe("daily input routes and jobs", () => {
	beforeEach(async () => {
		await seedMinimalDb();
		await env.DB.batch([
			env.DB.prepare("DELETE FROM daily_input_generation_locks"),
			env.DB.prepare("DELETE FROM daily_inputs"),
			env.DB.prepare("DELETE FROM daily_input_topics"),
		]);
		mockDailyInputQueueSend();
		vi.spyOn(env.PUSH_QUEUE, "send").mockResolvedValue(
			undefined as unknown as QueueSendResponse,
		);
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("rejects unauthenticated topic and input access with 401", async () => {
		const topicsRes = await workerFetch(
			new Request("http://example.com/api/daily-input/topics"),
		);
		expect(topicsRes.status).toBe(401);

		const inputsRes = await workerFetch(
			new Request("http://example.com/api/daily-inputs?status=unread"),
		);
		expect(inputsRes.status).toBe(401);
	});

	it("returns 404 for another user's topic and input", async () => {
		const owner = await loginUser();
		const other = await loginAdmin();
		const topic = await createTopic(owner.cookie, "英語", "単語の覚え方");
		const inputId = "00000000-0000-4000-b000-000000000001";
		await insertInput({
			id: inputId,
			userId: SEED.testUser.id,
			topicId: topic.id,
			title: "既存",
			body: "本文",
			status: "unread",
		});

		const patchRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}`, {
				method: "PATCH",
				headers: jsonHeaders(other.cookie),
				body: JSON.stringify({ title: "乗っ取り" }),
			}),
		);
		expect(patchRes.status).toBe(404);

		const retryRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}/retry`, {
				method: "POST",
				headers: { cookie: other.cookie },
			}),
		);
		expect(retryRes.status).toBe(404);

		const readRes = await workerFetch(
			new Request(`http://example.com/api/daily-inputs/${inputId}/read`, {
				method: "POST",
				headers: { cookie: other.cookie },
			}),
		);
		expect(readRes.status).toBe(404);
	});

	it("rejects a fourth enabled topic and allows create after disable", async () => {
		const { cookie } = await loginUser();
		const first = await createTopic(cookie, "一", "本文1");
		await createTopic(cookie, "二", "本文2");
		await createTopic(cookie, "三", "本文3");

		const fourth = await workerFetch(
			new Request("http://example.com/api/daily-input/topics", {
				method: "POST",
				headers: jsonHeaders(cookie),
				body: JSON.stringify({ title: "四", content: "本文4" }),
			}),
		);
		expect(fourth.status).toBe(409);
		await expect(fourth.json()).resolves.toMatchObject({
			error: "topic_limit_reached",
		});

		const disableRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${first.id}`, {
				method: "DELETE",
				headers: { cookie },
			}),
		);
		expect(disableRes.status).toBe(200);

		const retryCreate = await workerFetch(
			new Request("http://example.com/api/daily-input/topics", {
				method: "POST",
				headers: jsonHeaders(cookie),
				body: JSON.stringify({ title: "四", content: "本文4" }),
			}),
		);
		expect(retryCreate.status).toBe(201);
	});

	it("disables a topic and deletes unread and archived read inputs, keeps saved", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "数学", "証明のコツ");
		const unreadId = "00000000-0000-4000-b000-000000000011";
		const recentReadId = "00000000-0000-4000-b000-000000000012";
		const expiredReadId = "00000000-0000-4000-b000-000000000013";
		const savedId = "00000000-0000-4000-b000-000000000014";
		const recent = new Date().toISOString();
		const expired = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();

		await insertInput({
			id: unreadId,
			userId: SEED.testUser.id,
			topicId: topic.id,
			title: "未読",
			body: "未読本文",
			status: "unread",
		});
		await insertInput({
			id: recentReadId,
			userId: SEED.testUser.id,
			topicId: topic.id,
			title: "期限内既読",
			body: "既読本文",
			status: "read",
			readAt: recent,
		});
		await insertInput({
			id: expiredReadId,
			userId: SEED.testUser.id,
			topicId: topic.id,
			title: "期限切れアーカイブ",
			body: "古いアーカイブ",
			status: "archived",
			readAt: expired,
			archivedAt: expired,
		});
		await insertInput({
			id: savedId,
			userId: SEED.testUser.id,
			topicId: topic.id,
			title: "保存済み",
			body: "保存本文",
			status: "saved",
			readAt: recent,
			savedAt: recent,
		});

		const disableRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}`, {
				method: "DELETE",
				headers: { cookie },
			}),
		);
		expect(disableRes.status).toBe(200);

		const remaining = await env.DB.prepare(
			`SELECT id, status FROM daily_inputs WHERE topic_id = ? ORDER BY id`,
		)
			.bind(topic.id)
			.all<{ id: string; status: string }>();
		expect(remaining.results).toEqual([{ id: savedId, status: "saved" }]);

		const enabled = await env.DB.prepare(
			`SELECT enabled FROM daily_input_topics WHERE id = ?`,
		)
			.bind(topic.id)
			.first<{ enabled: number }>();
		expect(Number(enabled?.enabled)).toBe(0);
	});

	it("keeps same-day saved inputs in topic detail after generation prep", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "化学", "反応");
		const inputId = "00000000-0000-4000-b000-000000000031";
		await insertInput({
			id: inputId,
			userId: SEED.testUser.id,
			topicId: topic.id,
			title: "酸化",
			body: "酸化還元の基本",
			status: "unread",
		});
		const saveRes = await workerFetch(
			new Request(`http://example.com/api/daily-inputs/${inputId}/save`, {
				method: "POST",
				headers: { cookie },
			}),
		);
		expect(saveRes.status).toBe(200);

		const beforeRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}/inputs`, {
				headers: { cookie },
			}),
		);
		const beforeBody = (await beforeRes.json()) as {
			inputs: Array<{ id: string; status: string }>;
		};
		expect(beforeBody.inputs.some((row) => row.id === inputId && row.status === "saved")).toBe(
			true,
		);

		mockDailyInputAi("{}");
		await consumeDailyInputMessage({
			topicId: topic.id,
			userId: SEED.testUser.id,
			jstDate: jstToday(),
		});

		const afterDetailRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}/inputs`, {
				headers: { cookie },
			}),
		);
		const afterDetail = (await afterDetailRes.json()) as {
			inputs: Array<{ id: string; status: string }>;
		};
		expect(afterDetail.inputs.some((row) => row.id === inputId && row.status === "saved")).toBe(
			true,
		);

		const savedRes = await workerFetch(
			new Request("http://example.com/api/daily-inputs?status=saved", {
				headers: { cookie },
			}),
		);
		const savedBody = (await savedRes.json()) as { inputs: Array<{ id: string }> };
		expect(savedBody.inputs.some((row) => row.id === inputId)).toBe(true);
	});

	it("returns detail-visible saved inputs to read when unsaved", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "国語", "読解");
		const inputId = "00000000-0000-4000-b000-000000000021";
		await insertInput({
			id: inputId,
			userId: SEED.testUser.id,
			topicId: topic.id,
			title: "段落",
			body: "要点を先に掴む。",
			status: "unread",
		});

		const readRes = await workerFetch(
			new Request(`http://example.com/api/daily-inputs/${inputId}/read`, {
				method: "POST",
				headers: { cookie },
			}),
		);
		expect(readRes.status).toBe(200);
		const readBody = (await readRes.json()) as {
			input: { status: string; readAt: string | null };
		};
		expect(readBody.input.status).toBe("read");
		expect(readBody.input.readAt).toBeTruthy();

		const saveRes = await workerFetch(
			new Request(`http://example.com/api/daily-inputs/${inputId}/save`, {
				method: "POST",
				headers: { cookie },
			}),
		);
		expect(saveRes.status).toBe(200);
		const saveBody = (await saveRes.json()) as {
			input: { status: string; savedAt: string | null };
		};
		expect(saveBody.input.status).toBe("saved");
		expect(saveBody.input.savedAt).toBeTruthy();

		const unsaveRes = await workerFetch(
			new Request(`http://example.com/api/daily-inputs/${inputId}/unsave`, {
				method: "POST",
				headers: { cookie },
			}),
		);
		expect(unsaveRes.status).toBe(200);
		const unsaveBody = (await unsaveRes.json()) as {
			input: {
				status: string;
				savedAt: string | null;
				readAt: string | null;
				archivedAt: string | null;
			};
		};
		expect(unsaveBody.input.status).toBe("read");
		expect(unsaveBody.input.savedAt).toBeNull();
		expect(unsaveBody.input.readAt).toBeTruthy();
		expect(unsaveBody.input.archivedAt).toBeNull();

		const archiveRes = await workerFetch(
			new Request("http://example.com/api/daily-inputs?status=archived", {
				headers: { cookie },
			}),
		);
		const archiveBody = (await archiveRes.json()) as { inputs: Array<{ id: string }> };
		expect(archiveBody.inputs.some((row) => row.id === inputId)).toBe(false);

		const topicInputsRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}/inputs`, {
				headers: { cookie },
			}),
		);
		const topicInputs = (await topicInputsRes.json()) as {
			inputs: Array<{ id: string; status: string }>;
		};
		expect(topicInputs.inputs.some((row) => row.id === inputId && row.status === "read")).toBe(
			true,
		);
	});

	it("archives saved inputs that are no longer on topic detail when unsaved", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "理科", "実験");
		const inputId = "00000000-0000-4000-b000-000000000022";
		const savedAt = new Date().toISOString();
		await insertInput({
			id: inputId,
			userId: SEED.testUser.id,
			topicId: topic.id,
			title: "整理後",
			body: "詳細から外れた保存済み。",
			status: "saved",
			savedAt,
			topicDetailVisible: 0,
		});

		const unsaveRes = await workerFetch(
			new Request(`http://example.com/api/daily-inputs/${inputId}/unsave`, {
				method: "POST",
				headers: { cookie },
			}),
		);
		expect(unsaveRes.status).toBe(200);
		const unsaveBody = (await unsaveRes.json()) as {
			input: {
				status: string;
				savedAt: string | null;
				archivedAt: string | null;
			};
		};
		expect(unsaveBody.input.status).toBe("archived");
		expect(unsaveBody.input.savedAt).toBeNull();
		expect(unsaveBody.input.archivedAt).toBeTruthy();

		const archiveRes = await workerFetch(
			new Request("http://example.com/api/daily-inputs?status=archived", {
				headers: { cookie },
			}),
		);
		const archiveBody = (await archiveRes.json()) as { inputs: Array<{ id: string }> };
		expect(archiveBody.inputs.some((row) => row.id === inputId)).toBe(true);
	});

	it("adds three unread on same-day generation without archiving reads", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "音楽", "リズム");
		const readId = "00000000-0000-4000-b000-000000000086";
		const sameDayCreatedAt = new Date().toISOString();
		await insertInput({
			id: readId,
			userId: SEED.testUser.id,
			topicId: topic.id,
			title: "同日1既読",
			body: "本文",
			status: "read",
			readAt: sameDayCreatedAt,
			createdAt: sameDayCreatedAt,
		});

		mockDailyInputAi(VALID_INPUTS_JSON);
		await consumeDailyInputMessage({
			topicId: topic.id,
			userId: SEED.testUser.id,
			jstDate: jstToday(),
		});

		const archiveRes = await workerFetch(
			new Request("http://example.com/api/daily-inputs?status=archived", {
				headers: { cookie },
			}),
		);
		const archiveBody = (await archiveRes.json()) as { inputs: Array<{ id: string }> };
		expect(archiveBody.inputs.some((row) => row.id === readId)).toBe(false);

		const topicInputsRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}/inputs`, {
				headers: { cookie },
			}),
		);
		const topicInputs = (await topicInputsRes.json()) as {
			inputs: Array<{ id: string; status: string }>;
		};
		expect(topicInputs.inputs).toHaveLength(4);
		expect(topicInputs.inputs.filter((row) => row.status === "unread")).toHaveLength(3);
		expect(topicInputs.inputs.some((row) => row.id === readId && row.status === "read")).toBe(
			true,
		);
	});

	it("adds three unread when two reads remain without archiving on non-daily generation", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "体育", "ストレッチ");
		const readIds = [
			"00000000-0000-4000-b000-000000000087",
			"00000000-0000-4000-b000-000000000088",
		];
		const sameDayCreatedAt = new Date().toISOString();
		for (const [index, id] of readIds.entries()) {
			await insertInput({
				id,
				userId: SEED.testUser.id,
				topicId: topic.id,
				title: `同日既読${index + 1}`,
				body: `本文${index + 1}`,
				status: "read",
				readAt: sameDayCreatedAt,
				createdAt: sameDayCreatedAt,
			});
		}

		mockDailyInputAi(VALID_INPUTS_JSON);
		await consumeDailyInputMessage({
			topicId: topic.id,
			userId: SEED.testUser.id,
			jstDate: jstToday(),
		});

		const topicInputsRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}/inputs`, {
				headers: { cookie },
			}),
		);
		const topicInputs = (await topicInputsRes.json()) as {
			inputs: Array<{ status: string }>;
		};
		expect(topicInputs.inputs).toHaveLength(5);
		expect(topicInputs.inputs.filter((row) => row.status === "unread")).toHaveLength(3);
		expect(topicInputs.inputs.filter((row) => row.status === "read")).toHaveLength(2);
	});

	it("archives three reads and fills to three unread on the same JST day", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "倫理", "ケアの原則");
		const readIds = [
			"00000000-0000-4000-b000-000000000081",
			"00000000-0000-4000-b000-000000000082",
			"00000000-0000-4000-b000-000000000083",
		];
		const sameDayCreatedAt = new Date().toISOString();
		for (const [index, id] of readIds.entries()) {
			await insertInput({
				id,
				userId: SEED.testUser.id,
				topicId: topic.id,
				title: `同日既読${index + 1}`,
				body: `本文${index + 1}`,
				status: "read",
				readAt: sameDayCreatedAt,
				createdAt: sameDayCreatedAt,
			});
		}

		await organizeTopicForDaily(env.DB, topic.id);
		await organizeTopicForDaily(env.DB, topic.id);

		const run = mockDailyInputAi(VALID_INPUTS_JSON);
		const { ack } = await consumeDailyInputMessage(
			dailyInputQueueBody({
				topicId: topic.id,
				userId: SEED.testUser.id,
				jstDate: jstToday(),
				fromDailySchedule: true,
			}),
		);
		expect(ack).toHaveBeenCalledOnce();
		expect(run).toHaveBeenCalledOnce();

		const archiveRes = await workerFetch(
			new Request("http://example.com/api/daily-inputs?status=archived", {
				headers: { cookie },
			}),
		);
		const archiveBody = (await archiveRes.json()) as { inputs: Array<{ id: string }> };
		for (const id of readIds) {
			expect(archiveBody.inputs.some((row) => row.id === id)).toBe(true);
		}

		const topicInputsRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}/inputs`, {
				headers: { cookie },
			}),
		);
		const topicInputs = (await topicInputsRes.json()) as {
			inputs: Array<{ status: string }>;
		};
		expect(topicInputs.inputs).toHaveLength(3);
		expect(topicInputs.inputs.every((row) => row.status === "unread")).toBe(true);
	});

	it("archives one read and saves three new items on the next JST day", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "芸術", "色彩");
		const readId = "00000000-0000-4000-b000-000000000085";
		const createdAt = new Date().toISOString();
		await insertInput({
			id: readId,
			userId: SEED.testUser.id,
			topicId: topic.id,
			title: "単独既読",
			body: "本文",
			status: "read",
			readAt: createdAt,
			createdAt,
		});

		await organizeTopicForDaily(env.DB, topic.id);
		await organizeTopicForDaily(env.DB, topic.id);

		mockDailyInputAi(VALID_INPUTS_JSON);
		await consumeDailyInputMessage(
			dailyInputQueueBody({
				topicId: topic.id,
				userId: SEED.testUser.id,
				jstDate: jstOffsetDays(1),
				fromDailySchedule: true,
			}),
		);

		const archiveRes = await workerFetch(
			new Request("http://example.com/api/daily-inputs?status=archived", {
				headers: { cookie },
			}),
		);
		const archiveBody = (await archiveRes.json()) as { inputs: Array<{ id: string }> };
		expect(archiveBody.inputs.some((row) => row.id === readId)).toBe(true);

		const topicInputsRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}/inputs`, {
				headers: { cookie },
			}),
		);
		const topicInputs = (await topicInputsRes.json()) as {
			inputs: Array<{ status: string }>;
		};
		expect(topicInputs.inputs).toHaveLength(3);
		expect(topicInputs.inputs.every((row) => row.status === "unread")).toBe(true);
	});

	it("fills unread shortfall on same-day retry without archiving reads", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "数学", "因数分解");
		const jstDate = jstToday();
		await insertGenerationLock(topic.id, jstOffsetDays(-1));

		const readId = "00000000-0000-4000-b000-000000000094";
		await insertInput({
			id: readId,
			userId: SEED.testUser.id,
			topicId: topic.id,
			title: "前日既読",
			body: "本文",
			status: "read",
			readAt: "2026-12-30T00:00:00.000Z",
			createdAt: "2026-12-30T00:00:00.000Z",
		});

		const partialUnreadId = "00000000-0000-4000-b000-000000000095";
		await insertInput({
			id: partialUnreadId,
			userId: SEED.testUser.id,
			topicId: topic.id,
			title: "同日部分1",
			body: "本文1",
			status: "unread",
			createdAt: new Date().toISOString(),
		});

		mockDailyInputAi(
			JSON.stringify({
				inputs: [
					{ title: "追加1", body: "足りない分だけ追加する1。" },
					{ title: "追加2", body: "足りない分だけ追加する2。" },
				],
			}),
		);
		await consumeDailyInputMessage({
			topicId: topic.id,
			userId: SEED.testUser.id,
			jstDate,
		});

		const topicInputsRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}/inputs`, {
				headers: { cookie },
			}),
		);
		const topicInputs = (await topicInputsRes.json()) as {
			inputs: Array<{ id: string; status: string }>;
		};
		expect(topicInputs.inputs).toHaveLength(4);
		expect(topicInputs.inputs.filter((row) => row.status === "unread")).toHaveLength(3);
		expect(topicInputs.inputs.some((row) => row.id === partialUnreadId)).toBe(true);
		expect(topicInputs.inputs.some((row) => row.id === readId && row.status === "read")).toBe(
			true,
		);

		const archiveRes = await workerFetch(
			new Request("http://example.com/api/daily-inputs?status=archived", {
				headers: { cookie },
			}),
		);
		const archiveBody = (await archiveRes.json()) as { inputs: Array<{ id: string }> };
		expect(archiveBody.inputs.some((row) => row.id === readId)).toBe(false);
	});

	it("keeps prior unreads and adds one unread on new JST day with two unreads and one read", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "情報", "検索のコツ");
		await insertGenerationLock(topic.id, jstOffsetDays(-1));
		const readId = "00000000-0000-4000-b000-000000000091";
		const unreadIds = [
			"00000000-0000-4000-b000-000000000092",
			"00000000-0000-4000-b000-000000000093",
		];
		await insertInput({
			id: readId,
			userId: SEED.testUser.id,
			topicId: topic.id,
			title: "既読",
			body: "既読本文",
			status: "read",
			readAt: "2026-12-30T00:00:00.000Z",
		});
		for (const [index, id] of unreadIds.entries()) {
			await insertInput({
				id,
				userId: SEED.testUser.id,
				topicId: topic.id,
				title: `未読${index + 1}`,
				body: `未読本文${index + 1}`,
				status: "unread",
			});
		}

		await organizeTopicForDaily(env.DB, topic.id);

		mockDailyInputAi(
			JSON.stringify({
				inputs: [{ title: "追加1", body: "3件目の未読として足す。" }],
			}),
		);
		await consumeDailyInputMessage(
			dailyInputQueueBody({
				topicId: topic.id,
				userId: SEED.testUser.id,
				jstDate: jstToday(),
				fromDailySchedule: true,
			}),
		);

		const archiveRes = await workerFetch(
			new Request("http://example.com/api/daily-inputs?status=archived", {
				headers: { cookie },
			}),
		);
		const archiveBody = (await archiveRes.json()) as { inputs: Array<{ id: string }> };
		expect(archiveBody.inputs.some((row) => row.id === readId)).toBe(true);

		const topicInputsRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}/inputs`, {
				headers: { cookie },
			}),
		);
		const topicInputs = (await topicInputsRes.json()) as {
			inputs: Array<{ id: string; status: string }>;
		};
		expect(topicInputs.inputs).toHaveLength(3);
		expect(topicInputs.inputs.every((row) => row.status === "unread")).toBe(true);
		for (const id of unreadIds) {
			expect(topicInputs.inputs.some((row) => row.id === id)).toBe(true);
		}
	});

	it("archives three unarchived reads and saves a new set on the next JST day", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "化学", "反応式");
		const readIds = [
			"00000000-0000-4000-b000-000000000061",
			"00000000-0000-4000-b000-000000000062",
			"00000000-0000-4000-b000-000000000063",
		];
		for (const [index, id] of readIds.entries()) {
			await insertInput({
				id,
				userId: SEED.testUser.id,
				topicId: topic.id,
				title: `既読${index + 1}`,
				body: `本文${index + 1}`,
				status: "read",
				readAt: "2026-12-28T00:00:00.000Z",
			});
		}

		const nextJstDate = jstOffsetDays(1);
		await organizeTopicForDaily(env.DB, topic.id);
		mockDailyInputAi(VALID_INPUTS_JSON);
		await consumeDailyInputMessage(
			dailyInputQueueBody({
				topicId: topic.id,
				userId: SEED.testUser.id,
				jstDate: nextJstDate,
				fromDailySchedule: true,
			}),
		);

		const archiveRes = await workerFetch(
			new Request("http://example.com/api/daily-inputs?status=archived", {
				headers: { cookie },
			}),
		);
		const archiveBody = (await archiveRes.json()) as { inputs: Array<{ id: string }> };
		for (const id of readIds) {
			expect(archiveBody.inputs.some((row) => row.id === id)).toBe(true);
		}

		const unreadRes = await workerFetch(
			new Request("http://example.com/api/daily-inputs?status=unread", {
				headers: { cookie },
			}),
		);
		const unreadBody = (await unreadRes.json()) as {
			inputs: Array<{ topicId: string | null }>;
		};
		expect(
			unreadBody.inputs.filter((row) => row.topicId === topic.id),
		).toHaveLength(3);

		const topicInputsRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}/inputs`, {
				headers: { cookie },
			}),
		);
		const topicInputs = (await topicInputsRes.json()) as {
			inputs: Array<{ status: string }>;
		};
		expect(topicInputs.inputs).toHaveLength(3);
		expect(topicInputs.inputs.every((row) => row.status === "unread")).toBe(true);
	});

	it("archives reads even when generation yields no savable items", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "生物", "細胞");
		const inputId = "00000000-0000-4000-b000-000000000071";
		await insertInput({
			id: inputId,
			userId: SEED.testUser.id,
			topicId: topic.id,
			title: "既読のみ",
			body: "本文",
			status: "read",
			readAt: "2026-12-28T00:00:00.000Z",
		});

		await organizeTopicForDaily(env.DB, topic.id);

		mockDailyInputAi("{}");
		await consumeDailyInputMessage(
			dailyInputQueueBody({
				topicId: topic.id,
				userId: SEED.testUser.id,
				jstDate: jstOffsetDays(1),
				fromDailySchedule: true,
			}),
		);

		const archiveRes = await workerFetch(
			new Request("http://example.com/api/daily-inputs?status=archived", {
				headers: { cookie },
			}),
		);
		const archiveBody = (await archiveRes.json()) as { inputs: Array<{ id: string }> };
		expect(archiveBody.inputs.some((row) => row.id === inputId)).toBe(true);

		const topicInputsRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}/inputs`, {
				headers: { cookie },
			}),
		);
		const topicInputs = (await topicInputsRes.json()) as {
			inputs: Array<{ id: string; status: string }>;
		};
		expect(topicInputs.inputs).toHaveLength(0);
	});

	it("keeps read items off archive until daily organization runs", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "物理", "公式");
		const inputId = "00000000-0000-4000-b000-000000000051";
		await insertInput({
			id: inputId,
			userId: SEED.testUser.id,
			topicId: topic.id,
			title: "既読テスト",
			body: "本文",
			status: "unread",
		});

		const readRes = await workerFetch(
			new Request(`http://example.com/api/daily-inputs/${inputId}/read`, {
				method: "POST",
				headers: { cookie },
			}),
		);
		expect(readRes.status).toBe(200);

		const archiveRes = await workerFetch(
			new Request("http://example.com/api/daily-inputs?status=archived", {
				headers: { cookie },
			}),
		);
		const archiveBody = (await archiveRes.json()) as { inputs: Array<{ id: string }> };
		expect(archiveBody.inputs).toHaveLength(0);

		const topicInputsRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}/inputs`, {
				headers: { cookie },
			}),
		);
		const topicInputs = (await topicInputsRes.json()) as {
			inputs: Array<{ id: string; status: string }>;
		};
		expect(topicInputs.inputs.some((row) => row.id === inputId && row.status === "read")).toBe(
			true,
		);

		mockDailyInputAi(
			JSON.stringify({
				inputs: [
					{ title: "新規1", body: "新しい内容1" },
					{ title: "新規2", body: "新しい内容2" },
					{ title: "新規3", body: "新しい内容3" },
				],
			}),
		);
		await consumeDailyInputMessage({
			topicId: topic.id,
			userId: SEED.testUser.id,
			jstDate: jstToday(),
		});

		const archiveAfter = await workerFetch(
			new Request("http://example.com/api/daily-inputs?status=archived", {
				headers: { cookie },
			}),
		);
		const afterBody = (await archiveAfter.json()) as { inputs: Array<{ id: string }> };
		expect(afterBody.inputs.some((row) => row.id === inputId)).toBe(false);

		const topicAfterRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}/inputs`, {
				headers: { cookie },
			}),
		);
		const topicAfter = (await topicAfterRes.json()) as {
			inputs: Array<{ id: string; status: string }>;
		};
		expect(topicAfter.inputs).toHaveLength(4);
		expect(topicAfter.inputs.some((row) => row.id === inputId && row.status === "read")).toBe(
			true,
		);
		expect(topicAfter.inputs.filter((row) => row.status === "unread")).toHaveLength(3);
	});

	it("archives reads only when three unreads and an unarchived read remain", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "社会", "地理");
		const jstDate = jstToday();
		const readId = "00000000-0000-4000-b000-000000000097";
		await insertInput({
			id: readId,
			userId: SEED.testUser.id,
			topicId: topic.id,
			title: "混在既読",
			body: "本文",
			status: "read",
			readAt: "2026-12-30T00:00:00.000Z",
		});
		const unreadIds = [
			"00000000-0000-4000-b000-000000000098",
			"00000000-0000-4000-b000-000000000099",
			"00000000-0000-4000-b000-00000000009a",
		];
		for (const [index, id] of unreadIds.entries()) {
			await insertInput({
				id,
				userId: SEED.testUser.id,
				topicId: topic.id,
				title: `未読${index + 1}`,
				body: `本文${index + 1}`,
				status: "unread",
			});
		}

		await organizeTopicForDaily(env.DB, topic.id);

		const archiveRes = await workerFetch(
			new Request("http://example.com/api/daily-inputs?status=archived", {
				headers: { cookie },
			}),
		);
		const archiveBody = (await archiveRes.json()) as { inputs: Array<{ id: string }> };
		expect(archiveBody.inputs.some((row) => row.id === readId)).toBe(true);

		const topicInputsRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}/inputs`, {
				headers: { cookie },
			}),
		);
		const topicInputs = (await topicInputsRes.json()) as {
			inputs: Array<{ id: string; status: string }>;
		};
		expect(topicInputs.inputs).toHaveLength(3);
		expect(topicInputs.inputs.every((row) => row.status === "unread")).toBe(true);

		const run = mockDailyInputAi(VALID_INPUTS_JSON);
		await consumeDailyInputMessage(
			dailyInputQueueBody({
				topicId: topic.id,
				userId: SEED.testUser.id,
				jstDate,
				fromDailySchedule: true,
			}),
		);
		expect(run).not.toHaveBeenCalled();

		const lock = await env.DB.prepare(
			`SELECT topic_id FROM daily_input_generation_locks WHERE topic_id = ? AND jst_date = ?`,
		)
			.bind(topic.id, jstDate)
			.first<{ topic_id: string }>();
		expect(lock?.topic_id).toBe(topic.id);

		const needing = await dailyInputDb.listTopicsNeedingGeneration(env.DB, jstDate);
		expect(needing.some((row) => row.topicId === topic.id)).toBe(false);
	});

	it("allows same-day retry when two unreads and one read fill the visible set", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "技術", "安全");
		const readId = "00000000-0000-4000-b000-00000000009b";
		await insertInput({
			id: readId,
			userId: SEED.testUser.id,
			topicId: topic.id,
			title: "既読",
			body: "本文",
			status: "read",
			readAt: new Date().toISOString(),
		});
		for (const [index, id] of [
			"00000000-0000-4000-b000-00000000009c",
			"00000000-0000-4000-b000-00000000009d",
		].entries()) {
			await insertInput({
				id,
				userId: SEED.testUser.id,
				topicId: topic.id,
				title: `未読${index + 1}`,
				body: `本文${index + 1}`,
				status: "unread",
			});
		}

		const detailRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}`, {
				headers: { cookie },
			}),
		);
		const detailBody = (await detailRes.json()) as {
			topic: { canRetry: boolean; currentCount: number };
		};
		expect(detailBody.topic.currentCount).toBe(3);
		expect(detailBody.topic.canRetry).toBe(false);
		await markTopicGenerationNeedsRetry(topic.id);

		const detailAfterFail = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}`, {
				headers: { cookie },
			}),
		);
		const afterBody = (await detailAfterFail.json()) as {
			topic: { canRetry: boolean };
		};
		expect(afterBody.topic.canRetry).toBe(false);

		await clearTopicGenerationInProgress(topic.id);
		const detailAfterClear = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}`, {
				headers: { cookie },
			}),
		);
		const clearBody = (await detailAfterClear.json()) as {
			topic: { canRetry: boolean };
		};
		expect(clearBody.topic.canRetry).toBe(true);

		const send = mockDailyInputQueueSend();
		send.mockClear();
		const retryRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}/retry`, {
				method: "POST",
				headers: { cookie },
			}),
		);
		expect(retryRes.status).toBe(200);
		expect(send).toHaveBeenCalledOnce();
	});

	it("does not archive reads on non-daily generation when insert fails after validation", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "保健", "睡眠");
		const inputId = "00000000-0000-4000-b000-00000000009e";
		await insertInput({
			id: inputId,
			userId: SEED.testUser.id,
			topicId: topic.id,
			title: "既読のみ",
			body: "本文",
			status: "read",
			readAt: "2026-12-28T00:00:00.000Z",
		});

		mockDailyInputAi(VALID_INPUTS_JSON);
		const insertSpy = vi
			.spyOn(dailyInputDb, "insertGeneratedInputs")
			.mockRejectedValueOnce(new Error("insert failed"));

		const { retry } = await consumeDailyInputMessage({
			topicId: topic.id,
			userId: SEED.testUser.id,
			jstDate: jstToday(),
		});
		expect(retry).toHaveBeenCalledOnce();

		insertSpy.mockRestore();

		const archiveRes = await workerFetch(
			new Request("http://example.com/api/daily-inputs?status=archived", {
				headers: { cookie },
			}),
		);
		const archiveBody = (await archiveRes.json()) as { inputs: Array<{ id: string }> };
		expect(archiveBody.inputs.some((row) => row.id === inputId)).toBe(false);

		const topicInputsRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}/inputs`, {
				headers: { cookie },
			}),
		);
		const topicInputs = (await topicInputsRes.json()) as {
			inputs: Array<{ id: string; status: string }>;
		};
		expect(topicInputs.inputs.some((row) => row.id === inputId && row.status === "read")).toBe(
			true,
		);
	});

	it("enqueues generation on create and on retry after generation failure", async () => {
		const send = mockDailyInputQueueSend();
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "理科", "実験の見方");
		expect(send).toHaveBeenCalled();
		const createdMessage = send.mock.calls[0]?.[0] as {
			topicId: string;
			userId: string;
			jstDate: string;
		};
		expect(createdMessage).toMatchObject({
			topicId: topic.id,
			userId: SEED.testUser.id,
			jstDate: jstToday(),
		});

		send.mockClear();
		const blockedRetry = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}/retry`, {
				method: "POST",
				headers: { cookie },
			}),
		);
		expect(blockedRetry.status).toBe(409);

		await markTopicGenerationNeedsRetry(topic.id);
		await clearTopicGenerationInProgress(topic.id);
		const retryRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}/retry`, {
				method: "POST",
				headers: { cookie },
			}),
		);
		expect(retryRes.status).toBe(200);
		expect(send).toHaveBeenCalledOnce();
	});

	it("saves three inputs, locks the day, and enqueues one push", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "歴史", "年号の覚え方");
		const run = mockDailyInputAi(VALID_INPUTS_JSON);
		const pushSend = vi.spyOn(env.PUSH_QUEUE, "send");

		const { ack, retry } = await consumeDailyInputMessage({
			topicId: topic.id,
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
			new Request("http://example.com/api/daily-inputs?status=unread", {
				headers: { cookie },
			}),
		);
		const unreadBody = (await unreadRes.json()) as {
			inputs: Array<{ title: string }>;
		};
		expect(unreadBody.inputs).toHaveLength(3);

		const lock = await env.DB.prepare(
			`SELECT topic_id FROM daily_input_generation_locks WHERE topic_id = ? AND jst_date = ?`,
		)
			.bind(topic.id, jstToday())
			.first<{ topic_id: string }>();
		expect(lock?.topic_id).toBe(topic.id);

		expect(pushSend).toHaveBeenCalledOnce();
		expect(pushSend.mock.calls[0]?.[0]).toMatchObject({
			userId: SEED.testUser.id,
			notification: {
				title: "デイリーインプット",
				body: "歴史",
				tag: `daily-input:${topic.id}:${jstToday()}`,
				data: { url: `/daily-input/topics/${topic.id}` },
			},
		});

		run.mockClear();
		const second = await consumeDailyInputMessage({
			topicId: topic.id,
			userId: SEED.testUser.id,
			jstDate: jstToday(),
		});
		expect(second.ack).toHaveBeenCalledOnce();
		expect(run).not.toHaveBeenCalled();
	});

	it("saves duplicate and oversized titles and does not lock when short", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "英語", "熟語");
		mockDailyInputAi(
			JSON.stringify({
				inputs: [
					{ title: "分散学習", body: "1件目の本文です。" },
					{ title: "分散学習", body: "同題名でも保存する。" },
				],
			}),
		);

		const { ack } = await consumeDailyInputMessage({
			topicId: topic.id,
			userId: SEED.testUser.id,
			jstDate: jstToday(),
		});
		expect(ack).toHaveBeenCalledOnce();

		const unread = await env.DB.prepare(
			`SELECT title FROM daily_inputs WHERE topic_id = ? AND status = 'unread' ORDER BY title`,
		)
			.bind(topic.id)
			.all<{ title: string }>();
		const titles = unread.results?.map((row) => row.title) ?? [];
		expect(titles.filter((title) => title === "分散学習")).toHaveLength(2);

		const lock = await env.DB.prepare(
			`SELECT topic_id FROM daily_input_generation_locks WHERE topic_id = ?`,
		)
			.bind(topic.id)
			.first();
		expect(lock).toBeNull();

		const needsRetry = await env.DB.prepare(
			`SELECT generation_needs_retry FROM daily_input_topics WHERE id = ?`,
		)
			.bind(topic.id)
			.first<{ generation_needs_retry: number }>();
		expect(Number(needsRetry?.generation_needs_retry)).toBe(1);
	});

	it("locks on daily processing when three unreads need no generation", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "家庭科", "栄養");
		const jstDate = jstToday();
		for (const [index, id] of [
			"00000000-0000-4000-b000-0000000000a1",
			"00000000-0000-4000-b000-0000000000a2",
			"00000000-0000-4000-b000-0000000000a3",
		].entries()) {
			await insertInput({
				id,
				userId: SEED.testUser.id,
				topicId: topic.id,
				title: `未読${index + 1}`,
				body: `本文${index + 1}`,
				status: "unread",
			});
		}

		mockDailyInputAi(VALID_INPUTS_JSON);
		await consumeDailyInputMessage({
			topicId: topic.id,
			userId: SEED.testUser.id,
			jstDate,
		});

		const lock = await env.DB.prepare(
			`SELECT topic_id FROM daily_input_generation_locks WHERE topic_id = ? AND jst_date = ?`,
		)
			.bind(topic.id, jstDate)
			.first();
		expect(lock?.topic_id).toBe(topic.id);

		const readRes = await workerFetch(
			new Request(
				"http://example.com/api/daily-inputs/00000000-0000-4000-b000-0000000000a1/read",
				{ method: "POST", headers: { cookie } },
			),
		);
		expect(readRes.status).toBe(200);

		const retryRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}/retry`, {
				method: "POST",
				headers: { cookie },
			}),
		);
		expect(retryRes.status).toBe(409);
	});

	it("truncates over-limit title and body to 200 and 2000 graphemes on save", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "長文", "保存上限");
		const longTitle = repeatGrapheme("題", DAILY_INPUT_STORED_TITLE_MAX_GRAPHEMES + 10);
		const longBody = repeatGrapheme("文", DAILY_INPUT_STORED_BODY_MAX_GRAPHEMES + 20);
		mockDailyInputAi(
			JSON.stringify({
				inputs: [
					{ title: longTitle, body: longBody },
					{ title: "補助", body: "2件目です。" },
					{ title: "補助2", body: "3件目です。" },
				],
			}),
		);

		const { ack } = await consumeDailyInputMessage({
			topicId: topic.id,
			userId: SEED.testUser.id,
			jstDate: jstToday(),
		});
		expect(ack).toHaveBeenCalledOnce();

		const rows = await env.DB.prepare(
			`SELECT title, body FROM daily_inputs WHERE topic_id = ? ORDER BY created_at`,
		)
			.bind(topic.id)
			.all<{ title: string; body: string }>();
		const saved = rows.results?.[0];
		expect(saved).toBeDefined();
		expect(countGraphemeClusters(saved!.title)).toBe(
			DAILY_INPUT_STORED_TITLE_MAX_GRAPHEMES,
		);
		expect(countGraphemeClusters(saved!.body)).toBe(
			DAILY_INPUT_STORED_BODY_MAX_GRAPHEMES,
		);
		expect(saved!.title).toBe(longTitle.slice(0, DAILY_INPUT_STORED_TITLE_MAX_GRAPHEMES));
	});

	it("includes existing titles in the generation prompt", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "国語", "語彙");
		await insertInput({
			id: "00000000-0000-4000-b000-0000000000b1",
			userId: SEED.testUser.id,
			topicId: topic.id,
			title: "既出の題名",
			body: "既存本文",
			status: "unread",
		});
		const run = mockDailyInputAi(VALID_INPUTS_JSON);
		await consumeDailyInputMessage({
			topicId: topic.id,
			userId: SEED.testUser.id,
			jstDate: jstToday(),
		});
		const callInput = run.mock.calls[0]?.[1] as {
			messages: Array<{ role: string; content: string }>;
		};
		const userContent = callInput.messages.find((m) => m.role === "user")?.content;
		expect(userContent).toContain("既出の題名");
		expect(userContent).toContain("除外する既存題名");
	});

	it("rejects retry while generation_in_progress", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "生成中", "再試行ブロック");
		await markTopicGenerationNeedsRetry(topic.id);

		await env.DB.prepare(
			`UPDATE daily_input_topics SET generation_in_progress = 1 WHERE id = ?`,
		)
			.bind(topic.id)
			.run();

		const retryRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}/retry`, {
				method: "POST",
				headers: { cookie },
			}),
		);
		expect(retryRes.status).toBe(409);
		const body = (await retryRes.json()) as { error: string };
		expect(body.error).toBe("generation_in_progress");
	});

	it("rejects retry when generation_needs_retry is false", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "数学", "関数");
		await insertGenerationLock(topic.id, jstToday());
		const retryRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}/retry`, {
				method: "POST",
				headers: { cookie },
			}),
		);
		expect(retryRes.status).toBe(409);
	});

	it("allows retry before 06:00 JST when the previous day did not complete", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "物理", "力学");
		const today = jstToday();
		await markTopicGenerationNeedsRetry(topic.id);
		await clearTopicGenerationInProgress(topic.id);

		vi.useFakeTimers();
		vi.setSystemTime(new Date(`${today}T05:30:00+09:00`));
		try {
			const send = mockDailyInputQueueSend();
			send.mockClear();
			const retryRes = await workerFetch(
				new Request(`http://example.com/api/daily-input/topics/${topic.id}/retry`, {
					method: "POST",
					headers: { cookie },
				}),
			);
			expect(retryRes.status).toBe(200);
			expect(send).toHaveBeenCalledOnce();
		} finally {
			vi.useRealTimers();
		}
	});

	it("sets generation_needs_retry after queue retries are exhausted on AI failure", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "化学", "反応");
		const run = vi.fn().mockRejectedValue(new Error("ai down"));
		Object.assign(env, { AI: { run } });

		const finalAttempt = DAILY_INPUT_QUEUE_MAX_RETRIES + 1;
		const { ack, retry } = await consumeDailyInputMessage(
			{
				topicId: topic.id,
				userId: SEED.testUser.id,
				jstDate: jstToday(),
			},
			finalAttempt,
		);
		expect(retry).not.toHaveBeenCalled();
		expect(ack).toHaveBeenCalledOnce();

		const flag = await env.DB.prepare(
			`SELECT generation_needs_retry FROM daily_input_topics WHERE id = ?`,
		)
			.bind(topic.id)
			.first<{ generation_needs_retry: number }>();
		expect(Number(flag?.generation_needs_retry)).toBe(1);

		const topicRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}`, {
				headers: { cookie },
			}),
		);
		const topicBody = (await topicRes.json()) as { topic: { canRetry: boolean } };
		expect(topicBody.topic.canRetry).toBe(true);

		const retryRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}/retry`, {
				method: "POST",
				headers: { cookie },
			}),
		);
		expect(retryRes.status).toBe(200);
	});

	it("does not set generation_needs_retry on transient queue retry", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "生物", "細胞");
		const run = vi.fn().mockRejectedValue(new Error("ai down"));
		Object.assign(env, { AI: { run } });

		const { retry } = await consumeDailyInputMessage(
			{
				topicId: topic.id,
				userId: SEED.testUser.id,
				jstDate: jstToday(),
			},
			1,
		);
		expect(retry).toHaveBeenCalledOnce();

		const flag = await env.DB.prepare(
			`SELECT generation_needs_retry FROM daily_input_topics WHERE id = ?`,
		)
			.bind(topic.id)
			.first<{ generation_needs_retry: number }>();
		expect(Number(flag?.generation_needs_retry ?? 0)).toBe(0);
	});

	it("sets generation_needs_retry when create-time enqueue fails", async () => {
		const send = vi
			.spyOn(env.DAILY_INPUT_QUEUE, "send")
			.mockRejectedValue(new Error("queue down"));
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "地学", "火山");
		expect(send).toHaveBeenCalled();

		const flag = await env.DB.prepare(
			`SELECT generation_needs_retry FROM daily_input_topics WHERE id = ?`,
		)
			.bind(topic.id)
			.first<{ generation_needs_retry: number }>();
		expect(Number(flag?.generation_needs_retry)).toBe(1);

		const topicRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}`, {
				headers: { cookie },
			}),
		);
		const body = (await topicRes.json()) as { topic: { canRetry: boolean } };
		expect(body.topic.canRetry).toBe(true);
	});

	it("sets generation_needs_retry after insert failure exhausts queue retries", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "保健", "睡眠");
		mockDailyInputAi(VALID_INPUTS_JSON);
		const insertSpy = vi
			.spyOn(dailyInputDb, "insertGeneratedInputs")
			.mockRejectedValue(new Error("insert failed"));
		const finalAttempt = DAILY_INPUT_QUEUE_MAX_RETRIES + 1;

		const { ack, retry } = await consumeDailyInputMessage(
			{
				topicId: topic.id,
				userId: SEED.testUser.id,
				jstDate: jstToday(),
			},
			finalAttempt,
		);
		insertSpy.mockRestore();
		expect(retry).not.toHaveBeenCalled();
		expect(ack).toHaveBeenCalledOnce();

		const flag = await env.DB.prepare(
			`SELECT generation_needs_retry FROM daily_input_topics WHERE id = ?`,
		)
			.bind(topic.id)
			.first<{ generation_needs_retry: number }>();
		expect(Number(flag?.generation_needs_retry)).toBe(1);
	});

	it("organizes locked topics created before processing day without generation", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "早朝再試行", "テスト");
		const yesterday = offsetJstDate(jstToday(), -1);
		expect(yesterday).not.toBeNull();
		await env.DB.prepare(
			`UPDATE daily_input_topics SET created_at = ? WHERE id = ?`,
		)
			.bind(`${yesterday}T12:00:00.000Z`, topic.id)
			.run();
		await insertGenerationLock(topic.id, jstToday());

		const readId = "00000000-0000-4000-b000-0000000000a1";
		await insertInput({
			id: readId,
			userId: SEED.testUser.id,
			topicId: topic.id,
			title: "早朝既読",
			body: "本文",
			status: "read",
			readAt: new Date().toISOString(),
		});

		await organizeTopicForDaily(env.DB, topic.id);

		const archiveRes = await workerFetch(
			new Request("http://example.com/api/daily-inputs?status=archived", {
				headers: { cookie },
			}),
		);
		const archiveBody = (await archiveRes.json()) as { inputs: Array<{ id: string }> };
		expect(archiveBody.inputs.some((row) => row.id === readId)).toBe(true);

		const topicInputsRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}/inputs`, {
				headers: { cookie },
			}),
		);
		const topicInputs = (await topicInputsRes.json()) as {
			inputs: Array<{ id: string }>;
		};
		expect(topicInputs.inputs.some((row) => row.id === readId)).toBe(false);
	});

	it("skips daily organization for topics created and locked on the processing day", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "当日作成", "新規");
		await insertGenerationLock(topic.id, jstToday());
		const readId = "00000000-0000-4000-b000-0000000000b1";
		await insertInput({
			id: readId,
			userId: SEED.testUser.id,
			topicId: topic.id,
			title: "朝既読",
			body: "本文",
			status: "read",
			readAt: new Date().toISOString(),
		});
		expect(
			await shouldSkipDailyOrganizationForTopic(env.DB, topic.id, jstToday()),
		).toBe(true);
		await processDailyInputOrganization(env);
		const topicInputsRes = await workerFetch(
			new Request(`http://example.com/api/daily-input/topics/${topic.id}/inputs`, {
				headers: { cookie },
			}),
		);
		const topicInputs = (await topicInputsRes.json()) as {
			inputs: Array<{ id: string }>;
		};
		expect(topicInputs.inputs.some((row) => row.id === readId)).toBe(true);
	});

	it("continues scheduled enqueue for later topics when one send fails", async () => {
		const { cookie } = await loginUser();
		const first = await createTopic(cookie, "日次1", "先");
		const second = await createTopic(cookie, "日次2", "後");
		await clearTopicGenerationInProgress(first.id);
		await clearTopicGenerationInProgress(second.id);

		const send = mockDailyInputQueueSend();
		send.mockClear();

		send
			.mockImplementation(async (message: unknown) => {
				const body = message as { topicId: string };
				if (body.topicId === first.id) {
					throw new Error("queue_send_failed");
				}
				return undefined as unknown as QueueSendResponse;
			});

		await processDailyInputSchedule(env);

		const scheduledCalls = send.mock.calls
			.map((call) => call[0] as { topicId: string; fromDailySchedule?: boolean })
			.filter((body) => body.fromDailySchedule === true);
		expect(
			scheduledCalls.filter(
				(body) => body.topicId === first.id || body.topicId === second.id,
			),
		).toHaveLength(2);

		const firstFlag = await env.DB.prepare(
			`SELECT generation_needs_retry, generation_in_progress FROM daily_input_topics WHERE id = ?`,
		)
			.bind(first.id)
			.first<{ generation_needs_retry: number; generation_in_progress: number }>();
		expect(Number(firstFlag?.generation_needs_retry)).toBe(1);
		expect(Number(firstFlag?.generation_in_progress)).toBe(0);

		const secondMessage = send.mock.calls
			.map((call) => call[0] as { topicId: string; fromDailySchedule?: boolean })
			.find((body) => body.topicId === second.id);
		expect(secondMessage?.fromDailySchedule).toBe(true);
	});

	it("purges expired archived inputs and enqueues cron generation", async () => {
		const { cookie } = await loginUser();
		const topic = await createTopic(cookie, "地理", "地図");
		const expiredId = "00000000-0000-4000-b000-000000000041";
		await insertInput({
			id: expiredId,
			userId: SEED.testUser.id,
			topicId: topic.id,
			title: "古い既読",
			body: "削除対象",
			status: "archived",
			archivedAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString(),
		});

		await clearTopicGenerationInProgress(topic.id);

		const send = vi
			.spyOn(env.DAILY_INPUT_QUEUE, "send")
			.mockResolvedValue(undefined as unknown as QueueSendResponse);

		await processDailyInputSchedule(env);

		const expired = await env.DB.prepare(
			`SELECT id FROM daily_inputs WHERE id = ?`,
		)
			.bind(expiredId)
			.first();
		expect(expired).toBeNull();
		expect(send).toHaveBeenCalled();
		const cronMessage = send.mock.calls
			.map(
				(call) =>
					call[0] as {
						topicId: string;
						userId: string;
						jstDate: string;
						fromDailySchedule?: boolean;
					},
			)
			.find(
				(body) =>
					body.topicId === topic.id && body.fromDailySchedule === true,
			);
		expect(cronMessage).toEqual(
			expect.objectContaining({
				topicId: topic.id,
				userId: SEED.testUser.id,
				jstDate: jstToday(),
				fromDailySchedule: true,
			}),
		);
	});
});
