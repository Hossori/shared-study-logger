import { beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "cloudflare:workers";
import { loginAs, SEED, seedMinimalDb, workerFetch } from "./helpers";

describe("records routes", () => {
	beforeEach(async () => {
		await seedMinimalDb();
	});

	it("current client can CRUD a study record in a member group", async () => {
		const { cookie } = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);

		const createRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records`,
				{
					method: "POST",
					headers: {
						cookie,
						"content-type": "application/json",
					},
					body: JSON.stringify({
						studyDatetime: "2026-08-10T10:00:00.000Z",
						title: "Worker CRUD",
						memo: "memo",
						durationMinutes: 30,
					}),
				},
			),
		);
		expect(createRes.status).toBe(201);
		const created = (await createRes.json()) as {
			record: { id: string; title: string; durationMinutes: number | null };
		};
		expect(created.record.title).toBe("Worker CRUD");
		expect(created.record.durationMinutes).toBe(30);

		const listRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records`,
				{ headers: { cookie } },
			),
		);
		expect(listRes.status).toBe(200);
		const list = (await listRes.json()) as {
			records: Array<{ id: string }>;
		};
		expect(list.records.some((r) => r.id === created.record.id)).toBe(true);

		const patchRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records/${created.record.id}`,
				{
					method: "PATCH",
					headers: {
						cookie,
						"content-type": "application/json",
					},
					body: JSON.stringify({
						studyDatetime: "2026-08-10T11:00:00.000Z",
						title: "Worker CRUD edited",
						memo: "updated",
						durationMinutes: 40,
					}),
				},
			),
		);
		expect(patchRes.status).toBe(200);
		const patched = (await patchRes.json()) as {
			record: { durationMinutes: number | null };
		};
		expect(patched.record.durationMinutes).toBe(40);

		const deleteRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records/${created.record.id}`,
				{
					method: "DELETE",
					headers: { cookie },
				},
			),
		);
		expect(deleteRes.status).toBe(200);
	});

	it("returns 403 when another member edits or deletes a record", async () => {
		const admin = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);
		const createRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records`,
				{
					method: "POST",
					headers: {
						cookie: admin.cookie,
						"content-type": "application/json",
					},
					body: JSON.stringify({
						studyDatetime: "2026-08-10T10:00:00.000Z",
						title: "Admin record",
						memo: "memo",
					}),
				},
			),
		);
		expect(createRes.status).toBe(201);
		const created = (await createRes.json()) as { record: { id: string } };

		const other = await loginAs(
			workerFetch,
			SEED.testUser.email,
			SEED.testUser.password,
		);
		const patchRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records/${created.record.id}`,
				{
					method: "PATCH",
					headers: {
						cookie: other.cookie,
						"content-type": "application/json",
					},
					body: JSON.stringify({ title: "hijack" }),
				},
			),
		);
		expect(patchRes.status).toBe(403);

		const deleteRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records/${created.record.id}`,
				{
					method: "DELETE",
					headers: { cookie: other.cookie },
				},
			),
		);
		expect(deleteRes.status).toBe(403);
	});

	it("returns 403 for non-member group", async () => {
		const { cookie } = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);
		const response = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupOther}/records`,
				{ headers: { cookie } },
			),
		);
		expect(response.status).toBe(403);
	});

	it("enqueues push messages on create when other members exist", async () => {
		const send = vi
			.spyOn(env.PUSH_QUEUE, "send")
			.mockResolvedValue(undefined as unknown as QueueSendResponse);

		const { cookie } = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);
		const createRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records`,
				{
					method: "POST",
					headers: {
						cookie,
						"content-type": "application/json",
					},
					body: JSON.stringify({
						studyDatetime: null,
						title: "Queue enqueue",
					}),
				},
			),
		);
		expect(createRes.status).toBe(201);
		expect(send).toHaveBeenCalled();
		const firstCall = send.mock.calls[0];
		expect(firstCall).toBeDefined();
		const payload = firstCall![0] as {
			userId: string;
			notification: { title: string };
		};
		expect(payload.userId).toBe(SEED.testUser.id);
	});

	it("accepts durationMinutes on create and rejects out-of-range values", async () => {
		const { cookie } = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);

		const createdRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records`,
				{
					method: "POST",
					headers: {
						cookie,
						"content-type": "application/json",
					},
					body: JSON.stringify({
						studyDatetime: "2026-08-10T12:00:00.000Z",
						title: "With duration",
						durationMinutes: 50,
					}),
				},
			),
		);
		expect(createdRes.status).toBe(201);
		const created = (await createdRes.json()) as {
			record: { durationMinutes: number | null };
		};
		expect(created.record.durationMinutes).toBe(50);

		const valid15Res = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records`,
				{
					method: "POST",
					headers: {
						cookie,
						"content-type": "application/json",
					},
					body: JSON.stringify({
						studyDatetime: "2026-08-10T12:00:00.000Z",
						title: "With 15-minute duration",
						durationMinutes: 15,
					}),
				},
			),
		);
		expect(valid15Res.status).toBe(201);

		const valid7Res = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records`,
				{
					method: "POST",
					headers: {
						cookie,
						"content-type": "application/json",
					},
					body: JSON.stringify({
						studyDatetime: "2026-08-10T12:00:00.000Z",
						title: "With 7-minute duration",
						durationMinutes: 7,
					}),
				},
			),
		);
		expect(valid7Res.status).toBe(201);

		const invalidRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records`,
				{
					method: "POST",
					headers: {
						cookie,
						"content-type": "application/json",
					},
					body: JSON.stringify({
						studyDatetime: "2026-08-10T12:00:00.000Z",
						title: "Invalid duration",
						durationMinutes: 1440,
					}),
				},
			),
		);
		expect(invalidRes.status).toBe(400);
	});

	it("keeps durationMinutes when omitted on patch and allows clearing duration alone", async () => {
		const { cookie } = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);

		const createdRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records`,
				{
					method: "POST",
					headers: {
						cookie,
						"content-type": "application/json",
					},
					body: JSON.stringify({
						studyDatetime: "2026-08-10T12:00:00.000Z",
						title: "Keep duration",
						durationMinutes: 60,
					}),
				},
			),
		);
		expect(createdRes.status).toBe(201);
		const created = (await createdRes.json()) as { record: { id: string } };

		const omitRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records/${created.record.id}`,
				{
					method: "PATCH",
					headers: {
						cookie,
						"content-type": "application/json",
					},
					body: JSON.stringify({
						studyDatetime: "2026-08-10T13:00:00.000Z",
						title: "Keep duration edited",
					}),
				},
			),
		);
		expect(omitRes.status).toBe(200);
		const omitted = (await omitRes.json()) as {
			record: { durationMinutes: number | null };
		};
		expect(omitted.record.durationMinutes).toBe(60);

		const clearRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records/${created.record.id}`,
				{
					method: "PATCH",
					headers: {
						cookie,
						"content-type": "application/json",
					},
					body: JSON.stringify({
						studyDatetime: "2026-08-10T13:00:00.000Z",
						title: "Keep duration edited",
						durationMinutes: null,
					}),
				},
			),
		);
		expect(clearRes.status).toBe(200);
		const cleared = (await clearRes.json()) as {
			record: { durationMinutes: number | null };
		};
		expect(cleared.record.durationMinutes).toBeNull();
	});

	it("allows patch clearing studyDatetime when durationMinutes is omitted", async () => {
		const { cookie } = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);

		const createdRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records`,
				{
					method: "POST",
					headers: {
						cookie,
						"content-type": "application/json",
					},
					body: JSON.stringify({
						studyDatetime: "2026-08-10T12:00:00.000Z",
						title: "Duration keep guard",
						durationMinutes: 60,
					}),
				},
			),
		);
		expect(createdRes.status).toBe(201);
		const created = (await createdRes.json()) as {
			record: { id: string; createdAt: string };
		};

		const patchRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records/${created.record.id}`,
				{
					method: "PATCH",
					headers: {
						cookie,
						"content-type": "application/json",
					},
					body: JSON.stringify({
						studyDatetime: null,
						title: "Duration keep guard edited",
					}),
				},
			),
		);
		expect(patchRes.status).toBe(200);

		const listRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records`,
				{ headers: { cookie } },
			),
		);
		expect(listRes.status).toBe(200);
		const list = (await listRes.json()) as {
			records: Array<{
				id: string;
				title: string;
				studyDatetime: string;
				durationMinutes: number | null;
				createdAt: string;
			}>;
		};
		const stored = list.records.find((r) => r.id === created.record.id);
		expect(stored).toBeDefined();
		expect(stored!.title).toBe("Duration keep guard edited");
		expect(stored!.studyDatetime).toBe(created.record.createdAt);
		expect(stored!.durationMinutes).toBe(60);
	});

	it("allows patch clearing studyDatetime and durationMinutes together", async () => {
		const { cookie } = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);

		const createdRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records`,
				{
					method: "POST",
					headers: {
						cookie,
						"content-type": "application/json",
					},
					body: JSON.stringify({
						studyDatetime: "2026-08-10T12:00:00.000Z",
						title: "Clear both fields",
						durationMinutes: 60,
					}),
				},
			),
		);
		expect(createdRes.status).toBe(201);
		const created = (await createdRes.json()) as {
			record: { id: string; createdAt: string };
		};

		const patchRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records/${created.record.id}`,
				{
					method: "PATCH",
					headers: {
						cookie,
						"content-type": "application/json",
					},
					body: JSON.stringify({
						studyDatetime: null,
						title: "Clear both fields edited",
						durationMinutes: null,
					}),
				},
			),
		);
		expect(patchRes.status).toBe(200);
		const patched = (await patchRes.json()) as {
			record: {
				studyDatetime: string;
				durationMinutes: number | null;
				createdAt: string;
			};
		};
		expect(patched.record.studyDatetime).toBe(created.record.createdAt);
		expect(patched.record.durationMinutes).toBeNull();

		const listRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records`,
				{ headers: { cookie } },
			),
		);
		expect(listRes.status).toBe(200);
		const list = (await listRes.json()) as {
			records: Array<{
				id: string;
				studyDatetime: string;
				durationMinutes: number | null;
				createdAt: string;
			}>;
		};
		const stored = list.records.find((r) => r.id === created.record.id);
		expect(stored).toBeDefined();
		expect(stored!.studyDatetime).toBe(created.record.createdAt);
		expect(stored!.durationMinutes).toBeNull();
	});

	it("creates a record with null studyDatetime request uses createdAt", async () => {
		const { cookie } = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);

		const createRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records`,
				{
					method: "POST",
					headers: {
						cookie,
						"content-type": "application/json",
					},
					body: JSON.stringify({
						studyDatetime: null,
						title: "No datetime",
					}),
				},
			),
		);
		expect(createRes.status).toBe(201);
		const created = (await createRes.json()) as {
			record: {
				studyDatetime: string;
				durationMinutes: number | null;
				createdAt: string;
			};
		};
		expect(created.record.studyDatetime).toBe(created.record.createdAt);
		expect(created.record.durationMinutes).toBeNull();
	});

	it("accepts datetime-only create without durationMinutes", async () => {
		const { cookie } = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);

		const createRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records`,
				{
					method: "POST",
					headers: {
						cookie,
						"content-type": "application/json",
					},
					body: JSON.stringify({
						studyDatetime: "2026-08-10T10:00:00.000Z",
						title: "Datetime only",
					}),
				},
			),
		);
		expect(createRes.status).toBe(201);
		const created = (await createRes.json()) as {
			record: {
				studyDatetime: string;
				durationMinutes: number | null;
			};
		};
		expect(created.record.studyDatetime).toBe("2026-08-10T10:00:00.000Z");
		expect(created.record.durationMinutes).toBeNull();
	});

	it("rejects duration-only create (studyDatetime null with durationMinutes)", async () => {
		const { cookie } = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);

		const createRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records`,
				{
					method: "POST",
					headers: {
						cookie,
						"content-type": "application/json",
					},
					body: JSON.stringify({
						studyDatetime: null,
						title: "Duration only",
						durationMinutes: 30,
					}),
				},
			),
		);
		expect(createRes.status).toBe(400);

		const listRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records`,
				{ headers: { cookie } },
			),
		);
		expect(listRes.status).toBe(200);
		const list = (await listRes.json()) as {
			records: Array<{ title: string }>;
		};
		expect(list.records.some((r) => r.title === "Duration only")).toBe(false);
	});

	it("sorts by end datetime DESC, id DESC", async () => {
		const { cookie } = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);

		const post = (body: Record<string, unknown>) =>
			workerFetch(
				new Request(
					`http://example.com/api/groups/${SEED.groupMember}/records`,
					{
						method: "POST",
						headers: {
							cookie,
							"content-type": "application/json",
						},
						body: JSON.stringify(body),
					},
				),
			);

		const pastRes = await post({
			studyDatetime: "2000-01-01T00:00:00.000Z",
			title: "Past datetime",
			durationMinutes: 60,
		});
		expect(pastRes.status).toBe(201);

		const defaultRes = await post({
			studyDatetime: null,
			title: "Default datetime",
		});
		expect(defaultRes.status).toBe(201);
		const defaultBody = (await defaultRes.json()) as {
			record: { studyDatetime: string; createdAt: string };
		};
		expect(defaultBody.record.studyDatetime).toBe(
			defaultBody.record.createdAt,
		);

		const futureRes = await post({
			studyDatetime: "2099-01-01T00:00:00.000Z",
			title: "Future datetime",
			durationMinutes: 60,
		});
		expect(futureRes.status).toBe(201);

		const listRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records`,
				{ headers: { cookie } },
			),
		);
		expect(listRes.status).toBe(200);
		const list = (await listRes.json()) as {
			records: Array<{ title: string }>;
		};
		const titles = list.records.map((r) => r.title);
		const futureIdx = titles.indexOf("Future datetime");
		const defaultIdx = titles.indexOf("Default datetime");
		const pastIdx = titles.indexOf("Past datetime");
		expect(futureIdx).toBeGreaterThanOrEqual(0);
		expect(defaultIdx).toBeGreaterThanOrEqual(0);
		expect(pastIdx).toBeGreaterThanOrEqual(0);
		expect(futureIdx).toBeLessThan(defaultIdx);
		expect(defaultIdx).toBeLessThan(pastIdx);
	});

	it("sorts by end datetime when start is earlier but end is later", async () => {
		const { cookie } = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);

		const post = (body: Record<string, unknown>) =>
			workerFetch(
				new Request(
					`http://example.com/api/groups/${SEED.groupMember}/records`,
					{
						method: "POST",
						headers: {
							cookie,
							"content-type": "application/json",
						},
						body: JSON.stringify(body),
					},
				),
			);

		const endsLaterRes = await post({
			studyDatetime: "2020-01-01T10:00:00.000Z",
			title: "Ends later",
			durationMinutes: 180,
		});
		expect(endsLaterRes.status).toBe(201);

		const pointInTimeRes = await post({
			studyDatetime: "2020-01-01T12:45:00.000Z",
			title: "Point in time",
		});
		expect(pointInTimeRes.status).toBe(201);

		const endsSoonerRes = await post({
			studyDatetime: "2020-01-01T12:00:00.000Z",
			title: "Ends sooner",
			durationMinutes: 30,
		});
		expect(endsSoonerRes.status).toBe(201);

		const listRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records`,
				{ headers: { cookie } },
			),
		);
		expect(listRes.status).toBe(200);
		const list = (await listRes.json()) as {
			records: Array<{ title: string }>;
		};
		const titles = list.records.map((r) => r.title);
		const endsLaterIdx = titles.indexOf("Ends later");
		const pointInTimeIdx = titles.indexOf("Point in time");
		const endsSoonerIdx = titles.indexOf("Ends sooner");
		expect(endsLaterIdx).toBeGreaterThanOrEqual(0);
		expect(pointInTimeIdx).toBeGreaterThanOrEqual(0);
		expect(endsSoonerIdx).toBeGreaterThanOrEqual(0);
		expect(endsLaterIdx).toBeLessThan(pointInTimeIdx);
		expect(pointInTimeIdx).toBeLessThan(endsSoonerIdx);
	});

	it("breaks ties on end datetime by id DESC", async () => {
		const { cookie } = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);

		const post = (body: Record<string, unknown>) =>
			workerFetch(
				new Request(
					`http://example.com/api/groups/${SEED.groupMember}/records`,
					{
						method: "POST",
						headers: {
							cookie,
							"content-type": "application/json",
						},
						body: JSON.stringify(body),
					},
				),
			);

		await post({
			studyDatetime: "2020-01-01T12:00:00.000Z",
			title: "Same end A",
			durationMinutes: 30,
		});
		await post({
			studyDatetime: "2020-01-01T12:30:00.000Z",
			title: "Same end B",
		});

		const listRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records`,
				{ headers: { cookie } },
			),
		);
		expect(listRes.status).toBe(200);
		const list = (await listRes.json()) as {
			records: Array<{ id: string; title: string }>;
		};
		const sameEnd = list.records.filter(
			(r) => r.title === "Same end A" || r.title === "Same end B",
		);
		expect(sameEnd).toHaveLength(2);
		const idsDesc = [...sameEnd.map((r) => r.id)].sort((a, b) =>
			b.localeCompare(a),
		);
		expect(sameEnd.map((r) => r.id)).toEqual(idsDesc);
	});

	it("returns 400 for cursor with invalid sortKey format", async () => {
		const { cookie } = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);

		const badSortKeyCursor = btoa("2026-08-01T12:00:00.000Z|record-1");
		const listRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records?cursor=${encodeURIComponent(badSortKeyCursor)}`,
				{ headers: { cookie } },
			),
		);
		expect(listRes.status).toBe(400);
	});

	it("returns 400 for old 3-part cursor", async () => {
		const { cookie } = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);

		const legacyCursor = btoa(
			"2026-08-01T12:00:00.000Z|2026-08-01T13:00:00.000Z|record-1",
		);
		const listRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records?cursor=${encodeURIComponent(legacyCursor)}`,
				{ headers: { cookie } },
			),
		);
		expect(listRes.status).toBe(400);
	});

	it("filters records by userIds", async () => {
		const { cookie: adminCookie } = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);
		const { cookie: testCookie } = await loginAs(
			workerFetch,
			SEED.testUser.email,
			SEED.testUser.password,
		);

		const post = (
			cookie: string,
			title: string,
			studyDatetime: string,
		) =>
			workerFetch(
				new Request(
					`http://example.com/api/groups/${SEED.groupMember}/records`,
					{
						method: "POST",
						headers: {
							cookie,
							"content-type": "application/json",
						},
						body: JSON.stringify({
							studyDatetime,
							title,
							durationMinutes: 30,
						}),
					},
				),
			);

		await post(adminCookie, "Admin record", "2026-08-10T10:00:00.000Z");
		await post(testCookie, "Test user record", "2026-08-10T11:00:00.000Z");

		const adminOnlyRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records?userIds=${SEED.admin.id}`,
				{ headers: { cookie: adminCookie } },
			),
		);
		expect(adminOnlyRes.status).toBe(200);
		const adminOnly = (await adminOnlyRes.json()) as {
			records: Array<{ title: string; userId: string }>;
		};
		expect(adminOnly.records.every((r) => r.userId === SEED.admin.id)).toBe(
			true,
		);
		expect(adminOnly.records.some((r) => r.title === "Admin record")).toBe(
			true,
		);
		expect(
			adminOnly.records.some((r) => r.title === "Test user record"),
		).toBe(false);

		const bothRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records?userIds=${SEED.admin.id}&userIds=${SEED.testUser.id}`,
				{ headers: { cookie: adminCookie } },
			),
		);
		expect(bothRes.status).toBe(200);
		const both = (await bothRes.json()) as {
			records: Array<{ title: string }>;
		};
		expect(both.records.some((r) => r.title === "Admin record")).toBe(true);
		expect(both.records.some((r) => r.title === "Test user record")).toBe(
			true,
		);
	});

	it("paginates filtered records with the same userIds", async () => {
		const { cookie } = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);

		const post = (title: string, studyDatetime: string) =>
			workerFetch(
				new Request(
					`http://example.com/api/groups/${SEED.groupMember}/records`,
					{
						method: "POST",
						headers: {
							cookie,
							"content-type": "application/json",
						},
						body: JSON.stringify({
							studyDatetime,
							title,
							durationMinutes: 30,
						}),
					},
				),
			);

		await post("Filter page 1", "2026-08-10T10:00:00.000Z");
		await post("Filter page 2", "2026-08-10T09:00:00.000Z");
		await post("Filter page 3", "2026-08-10T08:00:00.000Z");

		const page1Res = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records?userIds=${SEED.admin.id}&limit=1`,
				{ headers: { cookie } },
			),
		);
		expect(page1Res.status).toBe(200);
		const page1 = (await page1Res.json()) as {
			records: Array<{ title: string; userId: string }>;
			nextCursor: string | null;
		};
		expect(page1.records).toHaveLength(1);
		expect(page1.records[0]!.userId).toBe(SEED.admin.id);
		expect(page1.records[0]!.title).toBe("Filter page 1");
		expect(page1.nextCursor).not.toBeNull();

		const page2Res = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records?userIds=${SEED.admin.id}&limit=1&cursor=${encodeURIComponent(page1.nextCursor!)}`,
				{ headers: { cookie } },
			),
		);
		expect(page2Res.status).toBe(200);
		const page2 = (await page2Res.json()) as {
			records: Array<{ title: string; userId: string }>;
		};
		expect(page2.records).toHaveLength(1);
		expect(page2.records[0]!.userId).toBe(SEED.admin.id);
		expect(page2.records[0]!.title).toBe("Filter page 2");
	});

	it("lists 100 records with reaction summaries without exceeding D1 bind limits", async () => {
		const { cookie } = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);
		const { cookie: testCookie } = await loginAs(
			workerFetch,
			SEED.testUser.email,
			SEED.testUser.password,
		);

		const now = "2026-08-10T10:00:00.000Z";
		const insertStatements = [];
		const recordIds: string[] = [];
		for (let i = 0; i < 100; i++) {
			const id = crypto.randomUUID();
			recordIds.push(id);
			insertStatements.push(
				env.DB.prepare(
					`INSERT INTO study_records
            (id, group_id, user_id, study_datetime, title, duration_minutes, memo, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				).bind(
					id,
					SEED.groupMember,
					SEED.admin.id,
					now,
					`Bulk record ${i}`,
					30,
					null,
					now,
					now,
				),
			);
		}
		await env.DB.batch(insertStatements);

		// 同一時刻の記録は id 降順で並ぶため、先頭と末尾は別チャンクで集計される
		const sortedIds = [...recordIds].sort().reverse();
		const reactedIds = [sortedIds[0], sortedIds[99]];
		for (const recordId of reactedIds) {
			const reactRes = await workerFetch(
				new Request(
					`http://example.com/api/groups/${SEED.groupMember}/records/${recordId}/reactions`,
					{
						method: "POST",
						headers: {
							cookie: testCookie,
							"content-type": "application/json",
						},
						body: JSON.stringify({ stamp: "thumbs_up" }),
					},
				),
			);
			expect(reactRes.status).toBe(201);
		}

		const listRes = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupMember}/records?limit=100`,
				{ headers: { cookie } },
			),
		);
		expect(listRes.status).toBe(200);
		const list = (await listRes.json()) as {
			records: Array<{
				id: string;
				reactions: Array<{ stamp: string; count: number; reactedByMe: boolean }>;
			}>;
		};
		expect(list.records).toHaveLength(100);
		for (const recordId of reactedIds) {
			const reacted = list.records.find((r) => r.id === recordId);
			expect(reacted?.reactions).toEqual(
				expect.arrayContaining([
					expect.objectContaining({
						stamp: "thumbs_up",
						count: 1,
						reactedByMe: false,
					}),
				]),
			);
		}
	});

	it("returns 403 for non-member even with userIds", async () => {
		const { cookie } = await loginAs(
			workerFetch,
			SEED.admin.email,
			SEED.admin.password,
		);
		const response = await workerFetch(
			new Request(
				`http://example.com/api/groups/${SEED.groupOther}/records?userIds=${SEED.admin.id}`,
				{ headers: { cookie } },
			),
		);
		expect(response.status).toBe(403);
	});
});
