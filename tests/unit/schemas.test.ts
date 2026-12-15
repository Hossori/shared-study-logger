import { describe, expect, it } from "vitest";
import {
	AVATAR_KEYS,
	AvatarKeySchema,
	REACTION_STAMPS,
	ChangePasswordRequestSchema,
	CreateAdminGroupRequestSchema,
	CreateAdminUserRequestSchema,
	AddGroupMemberRequestSchema,
	CreateInAppNotificationRequestSchema,
	CreateStudyRecordRequestSchema,
	DurationMinutesSchema,
	LoginRequestSchema,
	AddRecordReactionRequestSchema,
	ReactionStampSchema,
	REACTION_STAMP_LABEL,
	UpdateInAppNotificationRequestSchema,
	UpdateProfileRequestSchema,
	UpdateStudyRecordRequestSchema,
	UserRoleSchema,
	UserSchema,
	ListStudyRecordsQuerySchema,
} from "@shared/schemas";

describe("AvatarKeySchema", () => {
	it("matches AVATAR_KEYS order", () => {
		expect(AvatarKeySchema.options).toEqual([...AVATAR_KEYS]);
	});
});

describe("REACTION_STAMPS", () => {
	it("matches expected stamp order", () => {
		expect(REACTION_STAMPS).toEqual([
			"thumbs_up",
			"smile",
			"laugh",
			"astonished",
			"cry",
			"muscle",
		]);
	});
});

describe("LoginRequestSchema", () => {
	it("accepts valid email and password", () => {
		const result = LoginRequestSchema.safeParse({
			email: "admin@example.com",
			password: "ChangeMe123!",
		});
		expect(result.success).toBe(true);
	});

	it("rejects invalid email", () => {
		const result = LoginRequestSchema.safeParse({
			email: "not-an-email",
			password: "x",
		});
		expect(result.success).toBe(false);
	});

	it("rejects empty password", () => {
		const result = LoginRequestSchema.safeParse({
			email: "a@b.co",
			password: "",
		});
		expect(result.success).toBe(false);
	});
});

describe("UpdateProfileRequestSchema", () => {
	it("requires displayName, bio, and avatarKey", () => {
		expect(UpdateProfileRequestSchema.safeParse({}).success).toBe(false);
		expect(
			UpdateProfileRequestSchema.safeParse({ displayName: "管理者" }).success,
		).toBe(false);
	});

	it("accepts all profile fields", () => {
		const result = UpdateProfileRequestSchema.safeParse({
			displayName: "管理者",
			bio: null,
			avatarKey: null,
		});
		expect(result.success).toBe(true);
	});
});

describe("ChangePasswordRequestSchema", () => {
	it("rejects short newPassword", () => {
		const result = ChangePasswordRequestSchema.safeParse({
			currentPassword: "old",
			newPassword: "short",
		});
		expect(result.success).toBe(false);
	});

	it("accepts valid passwords", () => {
		const result = ChangePasswordRequestSchema.safeParse({
			currentPassword: "ChangeMe123!",
			newPassword: "NewPassword1!",
		});
		expect(result.success).toBe(true);
	});
});

describe("CreateStudyRecordRequestSchema", () => {
	it("accepts studyDatetime without durationMinutes", () => {
		const result = CreateStudyRecordRequestSchema.safeParse({
			studyDatetime: "2026-08-01T12:00:00.000Z",
			title: "数学",
			memo: "演習",
		});
		expect(result.success).toBe(true);
	});

	it("accepts optional durationMinutes from 1 through 1439", () => {
		expect(
			CreateStudyRecordRequestSchema.safeParse({
				studyDatetime: "2026-08-01T12:00:00.000Z",
				title: "数学",
				durationMinutes: 5,
			}).success,
		).toBe(true);
		expect(
			CreateStudyRecordRequestSchema.safeParse({
				studyDatetime: "2026-08-01T12:00:00.000Z",
				title: "数学",
				durationMinutes: 15,
			}).success,
		).toBe(true);
		expect(
			CreateStudyRecordRequestSchema.safeParse({
				studyDatetime: "2026-08-01T12:00:00.000Z",
				title: "数学",
				durationMinutes: 30,
			}).success,
		).toBe(true);
		expect(
			CreateStudyRecordRequestSchema.safeParse({
				studyDatetime: "2026-08-01T12:00:00.000Z",
				title: "数学",
				durationMinutes: 720,
			}).success,
		).toBe(true);
		expect(
			CreateStudyRecordRequestSchema.safeParse({
				studyDatetime: "2026-08-01T12:00:00.000Z",
				title: "数学",
				durationMinutes: 7,
			}).success,
		).toBe(true);
		expect(
			CreateStudyRecordRequestSchema.safeParse({
				studyDatetime: "2026-08-01T12:00:00.000Z",
				title: "数学",
				durationMinutes: 1439,
			}).success,
		).toBe(true);
	});

	it("rejects durationMinutes outside 1..1439", () => {
		expect(
			CreateStudyRecordRequestSchema.safeParse({
				studyDatetime: "2026-08-01T12:00:00.000Z",
				title: "数学",
				durationMinutes: -1,
			}).success,
		).toBe(false);
		expect(
			CreateStudyRecordRequestSchema.safeParse({
				studyDatetime: "2026-08-01T12:00:00.000Z",
				title: "数学",
				durationMinutes: 0,
			}).success,
		).toBe(false);
		expect(
			CreateStudyRecordRequestSchema.safeParse({
				studyDatetime: "2026-08-01T12:00:00.000Z",
				title: "数学",
				durationMinutes: 1440,
			}).success,
		).toBe(false);
	});

	it("rejects empty title", () => {
		const result = CreateStudyRecordRequestSchema.safeParse({
			studyDatetime: "2026-08-01T12:00:00.000Z",
			title: "",
			durationMinutes: 30,
		});
		expect(result.success).toBe(false);
	});

	it("accepts both studyDatetime and durationMinutes null", () => {
		expect(
			CreateStudyRecordRequestSchema.safeParse({
				studyDatetime: null,
				title: "数学",
			}).success,
		).toBe(true);
		expect(
			CreateStudyRecordRequestSchema.safeParse({
				studyDatetime: null,
				title: "数学",
				durationMinutes: null,
			}).success,
		).toBe(true);
	});

	it("accepts studyDatetime set with durationMinutes null or omitted", () => {
		expect(
			CreateStudyRecordRequestSchema.safeParse({
				studyDatetime: "2026-08-01T12:00:00.000Z",
				title: "数学",
			}).success,
		).toBe(true);
		expect(
			CreateStudyRecordRequestSchema.safeParse({
				studyDatetime: "2026-08-01T12:00:00.000Z",
				title: "数学",
				durationMinutes: null,
			}).success,
		).toBe(true);
	});

	it("accepts both studyDatetime and durationMinutes set", () => {
		expect(
			CreateStudyRecordRequestSchema.safeParse({
				studyDatetime: "2026-08-01T12:00:00.000Z",
				title: "数学",
				durationMinutes: 30,
			}).success,
		).toBe(true);
	});

	it("rejects durationMinutes without studyDatetime", () => {
		expect(
			CreateStudyRecordRequestSchema.safeParse({
				studyDatetime: null,
				title: "数学",
				durationMinutes: 30,
			}).success,
		).toBe(false);
		expect(
			CreateStudyRecordRequestSchema.safeParse({
				studyDatetime: null,
				title: "数学",
				durationMinutes: 5,
			}).success,
		).toBe(false);
	});
});

describe("UpdateStudyRecordRequestSchema", () => {
	it("rejects durationMinutes without studyDatetime", () => {
		expect(
			UpdateStudyRecordRequestSchema.safeParse({
				studyDatetime: null,
				title: "数学",
				durationMinutes: 30,
			}).success,
		).toBe(false);
	});

	it("accepts studyDatetime set with durationMinutes null", () => {
		expect(
			UpdateStudyRecordRequestSchema.safeParse({
				studyDatetime: "2026-08-01T12:00:00.000Z",
				title: "数学",
				durationMinutes: null,
			}).success,
		).toBe(true);
	});

	it("accepts both null", () => {
		expect(
			UpdateStudyRecordRequestSchema.safeParse({
				studyDatetime: null,
				title: "数学",
				durationMinutes: null,
			}).success,
		).toBe(true);
	});
});

describe("UserRoleSchema", () => {
	it("accepts ADMIN and USER", () => {
		expect(UserRoleSchema.safeParse("ADMIN").success).toBe(true);
		expect(UserRoleSchema.safeParse("USER").success).toBe(true);
	});

	it("rejects unknown roles", () => {
		expect(UserRoleSchema.safeParse("admin").success).toBe(false);
		expect(UserRoleSchema.safeParse("SUPERUSER").success).toBe(false);
	});
});

describe("UserSchema", () => {
	const validUser = {
		id: "00000000-0000-4000-a000-000000000001",
		email: "admin@example.com",
		displayName: "管理者",
		role: "ADMIN",
		bio: null,
		avatarKey: null,
		timeInputMode: "default",
		createdAt: "2026-08-01T00:00:00.000Z",
	};

	it("accepts a user with role", () => {
		expect(UserSchema.safeParse(validUser).success).toBe(true);
	});

	it("rejects a non-UUID id and a non-ISO createdAt", () => {
		expect(UserSchema.safeParse({ ...validUser, id: "user-1" }).success).toBe(
			false,
		);
		expect(
			UserSchema.safeParse({
				...validUser,
				createdAt: "2026-08-01 00:00:00",
			}).success,
		).toBe(false);
	});

	it("rejects missing role", () => {
		expect(
			UserSchema.safeParse({
				id: validUser.id,
				email: validUser.email,
				displayName: validUser.displayName,
				bio: validUser.bio,
				avatarKey: validUser.avatarKey,
				timeInputMode: validUser.timeInputMode,
				createdAt: validUser.createdAt,
			}).success,
		).toBe(false);
	});

	it("rejects invalid role", () => {
		expect(
			UserSchema.safeParse({ ...validUser, role: "GOD" }).success,
		).toBe(false);
	});
});

describe("CreateInAppNotificationRequestSchema", () => {
	it("accepts trimmed title and body", () => {
		const result = CreateInAppNotificationRequestSchema.safeParse({
			title: "  お知らせ  ",
			body: " 本文 ",
		});
		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data.title).toBe("お知らせ");
			expect(result.data.body).toBe("本文");
		}
	});

	it("rejects empty title or body", () => {
		expect(
			CreateInAppNotificationRequestSchema.safeParse({
				title: "   ",
				body: "本文",
			}).success,
		).toBe(false);
		expect(
			CreateInAppNotificationRequestSchema.safeParse({
				title: "お知らせ",
				body: "",
			}).success,
		).toBe(false);
	});
});

describe("UpdateInAppNotificationRequestSchema", () => {
	it("accepts enabled boolean", () => {
		expect(
			UpdateInAppNotificationRequestSchema.safeParse({ enabled: false })
				.success,
		).toBe(true);
	});

	it("rejects missing enabled", () => {
		expect(UpdateInAppNotificationRequestSchema.safeParse({}).success).toBe(
			false,
		);
	});
});

describe("CreateAdminUserRequestSchema", () => {
	const valid = {
		email: "new@example.com",
		password: "Password1!",
		displayName: "新規ユーザー",
	};

	it("accepts a valid payload and trims displayName", () => {
		const result = CreateAdminUserRequestSchema.safeParse({
			...valid,
			displayName: "  新規ユーザー  ",
		});
		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data.displayName).toBe("新規ユーザー");
		}
	});

	it("rejects invalid email", () => {
		expect(
			CreateAdminUserRequestSchema.safeParse({
				...valid,
				email: "not-an-email",
			}).success,
		).toBe(false);
	});

	it("rejects short password", () => {
		expect(
			CreateAdminUserRequestSchema.safeParse({
				...valid,
				password: "short",
			}).success,
		).toBe(false);
	});

	it("rejects empty displayName", () => {
		expect(
			CreateAdminUserRequestSchema.safeParse({
				...valid,
				displayName: "   ",
			}).success,
		).toBe(false);
	});
});

describe("CreateAdminGroupRequestSchema", () => {
	it("accepts a trimmed name", () => {
		const result = CreateAdminGroupRequestSchema.safeParse({
			name: "  新グループ  ",
		});
		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data.name).toBe("新グループ");
		}
	});

	it("rejects empty name", () => {
		expect(
			CreateAdminGroupRequestSchema.safeParse({ name: "   " }).success,
		).toBe(false);
	});
});

describe("AddGroupMemberRequestSchema", () => {
	it("accepts a userId", () => {
		expect(
			AddGroupMemberRequestSchema.safeParse({
				userId: "00000000-0000-4000-a000-000000000005",
			}).success,
		).toBe(true);
	});

	it("rejects empty userId", () => {
		expect(AddGroupMemberRequestSchema.safeParse({ userId: "" }).success).toBe(
			false,
		);
	});
});

describe("ReactionStampSchema", () => {
	it("accepts the six stamp keys", () => {
		expect(ReactionStampSchema.safeParse("thumbs_up").success).toBe(true);
		expect(ReactionStampSchema.safeParse("smile").success).toBe(true);
		expect(ReactionStampSchema.safeParse("laugh").success).toBe(true);
		expect(ReactionStampSchema.safeParse("astonished").success).toBe(true);
		expect(ReactionStampSchema.safeParse("cry").success).toBe(true);
		expect(ReactionStampSchema.safeParse("muscle").success).toBe(true);
	});

	it("rejects emoji and unknown keys", () => {
		expect(ReactionStampSchema.safeParse("👍").success).toBe(false);
		expect(ReactionStampSchema.safeParse("unknown").success).toBe(false);
		expect(ReactionStampSchema.safeParse("").success).toBe(false);
	});

	it("maps stamps to Japanese accessible labels", () => {
		expect(REACTION_STAMP_LABEL).toEqual({
			thumbs_up: "いいね",
			smile: "ニッコリ",
			laugh: "笑う",
			astonished: "驚く",
			cry: "泣く",
			muscle: "がんばれ",
		});
	});
});

const USER_A = "00000000-0000-4000-a000-00000000000a";
const USER_B = "00000000-0000-4000-a000-00000000000b";

describe("DurationMinutesSchema", () => {
	it("accepts integers from 1 through 1439", () => {
		expect(DurationMinutesSchema.safeParse(1).success).toBe(true);
		expect(DurationMinutesSchema.safeParse(7).success).toBe(true);
		expect(DurationMinutesSchema.safeParse(60).success).toBe(true);
		expect(DurationMinutesSchema.safeParse(1439).success).toBe(true);
	});

	it("rejects values outside the range", () => {
		expect(DurationMinutesSchema.safeParse(0).success).toBe(false);
		expect(DurationMinutesSchema.safeParse(1440).success).toBe(false);
		expect(DurationMinutesSchema.safeParse(-1).success).toBe(false);
	});
});

describe("ListStudyRecordsQuerySchema", () => {
	it("normalizes a single userIds string to an array", () => {
		const result = ListStudyRecordsQuerySchema.safeParse({ userIds: USER_A });
		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data.userIds).toEqual([USER_A]);
		}
	});

	it("rejects a non-UUID userId", () => {
		expect(ListStudyRecordsQuerySchema.safeParse({ userIds: "a" }).success).toBe(
			false,
		);
	});

	it("accepts userIds array", () => {
		const result = ListStudyRecordsQuerySchema.safeParse({
			userIds: [USER_A, USER_B],
		});
		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data.userIds).toEqual([USER_A, USER_B]);
		}
	});

	it("treats empty userIds as unspecified", () => {
		expect(
			ListStudyRecordsQuerySchema.safeParse({ userIds: [] }).success,
		).toBe(true);
		expect(
			ListStudyRecordsQuerySchema.safeParse({ userIds: [] }).data?.userIds,
		).toBeUndefined();
		expect(
			ListStudyRecordsQuerySchema.safeParse({}).data?.userIds,
		).toBeUndefined();
	});

	it("rejects more than 50 userIds", () => {
		const userIds = Array.from(
			{ length: 51 },
			(_, i) => `00000000-0000-4000-a000-${i.toString(16).padStart(12, "0")}`,
		);
		expect(
			ListStudyRecordsQuerySchema.safeParse({ userIds }).success,
		).toBe(false);
	});

	it("keeps default limit of 20", () => {
		const result = ListStudyRecordsQuerySchema.safeParse({});
		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data.limit).toBe(20);
		}
	});
});

describe("AddRecordReactionRequestSchema", () => {
	it("accepts a valid stamp", () => {
		const result = AddRecordReactionRequestSchema.safeParse({
			stamp: "smile",
		});
		expect(result.success).toBe(true);
	});

	it("rejects missing stamp", () => {
		expect(AddRecordReactionRequestSchema.safeParse({}).success).toBe(false);
	});

	it("rejects invalid stamp", () => {
		expect(
			AddRecordReactionRequestSchema.safeParse({ stamp: "heart" }).success,
		).toBe(false);
	});
});
