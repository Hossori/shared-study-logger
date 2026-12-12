import { describe, expect, it } from "vitest";
import { RECORD_MEMO_MAX, RECORD_TITLE_MAX } from "@shared/schemas";
import {
  addDurationToClock,
  buildRecordFormSource,
  CreateRecordFormSchema,
  UpdateRecordFormSchema,
  clampDurationDraft,
  durationFromStartAndEndClock,
  formatClockTime,
  formatEndClockLabel,
  FUTURE_STUDY_DATETIME_WARNING,
  hasFutureStudyDatetimeInput,
  formatDurationMinutes,
  formatJaDateWithWeekday,
  formatRecordCardDatetime,
  formatRecordDatetime,
  formatStudyDatetimeLabel,
  getDurationBadgeTier,
  isRecordDateString,
  localDateToRecordDateString,
  parseDatetimeLocalToIso,
  parseRecordDatetime,
  recordDateStringToLocalDate,
  shouldShowDurationBadge,
  STUDY_DURATION_HELP_TEXT,
  toDatetimeLocalString,
} from "../../src/react-app/features/records/form/recordFormUtils";

describe("recordFormUtils", () => {
  it("parseDatetimeLocalToIso returns ISO or null", () => {
    const iso = parseDatetimeLocalToIso("2026-08-01T12:00");
    expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(parseDatetimeLocalToIso("")).toBeNull();
    expect(parseDatetimeLocalToIso("not-a-date")).toBeNull();
  });

  it("toDatetimeLocalString formats valid ISO", () => {
    const local = toDatetimeLocalString("2026-08-01T12:00:00.000Z");
    expect(local).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(toDatetimeLocalString("bad")).toBe("");
  });

  it("toDatetimeLocalString snaps minutes to 5-minute steps", () => {
    expect(
      toDatetimeLocalString(new Date(2026, 7, 1, 9, 2, 0).toISOString()),
    ).toBe("2026-08-01T09:00");
    expect(
      toDatetimeLocalString(new Date(2026, 7, 1, 9, 58, 0).toISOString()),
    ).toBe("2026-08-01T10:00");
  });

  it("recordDateStringToLocalDate and localDateToRecordDateString round-trip", () => {
    const local = recordDateStringToLocalDate("2026-08-10");
    expect(local.getFullYear()).toBe(2026);
    expect(local.getMonth()).toBe(7);
    expect(local.getDate()).toBe(10);
    expect(localDateToRecordDateString(local)).toBe("2026-08-10");
    expect(recordDateStringToLocalDate("2026-08-10").getDate()).toBe(10);
  });

  it("parseRecordDatetime and formatRecordDatetime round-trip", () => {
    expect(parseRecordDatetime("2026-08-10T09:05")).toEqual({
      date: "2026-08-10",
      hour: 9,
      minute: 5,
    });
    expect(formatRecordDatetime("2026-08-10", 9, 5)).toBe("2026-08-10T09:05");
    expect(parseRecordDatetime("")).toBeNull();
    expect(parseRecordDatetime("2026-08-10T24:00")).toBeNull();
    expect(parseRecordDatetime("T15:58")).toBeNull();
    expect(isRecordDateString("2026-08-10")).toBe(true);
    expect(isRecordDateString("")).toBe(false);
    expect(isRecordDateString("08/28/2026")).toBe(false);
  });

  it("STUDY_DURATION_HELP_TEXT explains end time linkage", () => {
    expect(STUDY_DURATION_HELP_TEXT).toBe("学習日時の終了時刻と連動します");
  });

  it("formatDurationMinutes uses hours and minutes", () => {
    expect(formatDurationMinutes(5)).toBe("5分");
    expect(formatDurationMinutes(10)).toBe("10分");
    expect(formatDurationMinutes(60)).toBe("1時間");
    expect(formatDurationMinutes(90)).toBe("1時間30分");
    expect(formatDurationMinutes(1435)).toBe("23時間55分");
  });

  it("getDurationBadgeTier maps minutes to tier boundaries", () => {
    expect(getDurationBadgeTier(5)).toBe("under1h");
    expect(getDurationBadgeTier(59)).toBe("under1h");
    expect(getDurationBadgeTier(60)).toBe("h1to3");
    expect(getDurationBadgeTier(179)).toBe("h1to3");
    expect(getDurationBadgeTier(180)).toBe("h3to5");
    expect(getDurationBadgeTier(299)).toBe("h3to5");
    expect(getDurationBadgeTier(300)).toBe("h5to10");
    expect(getDurationBadgeTier(599)).toBe("h5to10");
    expect(getDurationBadgeTier(600)).toBe("h10plus");
    expect(getDurationBadgeTier(1435)).toBe("h10plus");
  });

  it("formatClockTime uses unpadded hours and 2-digit minutes", () => {
    expect(formatClockTime(0, 0)).toBe("0:00");
    expect(formatClockTime(23, 30)).toBe("23:30");
    expect(formatClockTime(25, 0)).toBe("25:00");
  });

  it("addDurationToClock wraps past midnight as 24h overflow", () => {
    expect(addDurationToClock(23, 30, 90)).toEqual({
      displayHour: 25,
      displayMinute: 0,
    });
  });

  it("formatJaDateWithWeekday formats date and weekday", () => {
    const date = new Date(2026, 11, 28);
    expect(formatJaDateWithWeekday(date)).toBe("2026年12月28日(月)");
  });

  it("formatStudyDatetimeLabel shows range when duration is set", () => {
    const iso = new Date(2026, 11, 28, 23, 30).toISOString();
    expect(formatStudyDatetimeLabel(iso, 90)).toBe(
      "2026年12月28日(月) 23:30-翌1:00",
    );
  });

  it("formatEndClockLabel prefixes 翌 when crossing midnight", () => {
    expect(formatEndClockLabel(24, 0)).toBe("翌0:00");
    expect(formatEndClockLabel(25, 30)).toBe("翌1:30");
    expect(formatEndClockLabel(23, 0)).toBe("23:00");
  });

  it("formatStudyDatetimeLabel shows start only without duration", () => {
    const iso = new Date(2026, 11, 28, 23, 30).toISOString();
    expect(formatStudyDatetimeLabel(iso, null)).toBe(
      "2026年12月28日(月) 23:30",
    );
    expect(formatStudyDatetimeLabel(iso, 0)).toBe("2026年12月28日(月) 23:30");
  });

  it("formatRecordCardDatetime uses studyDatetime", () => {
    const studyDatetime = new Date(2026, 11, 28, 15, 51).toISOString();
    const createdAt = new Date(2026, 11, 27, 10, 0).toISOString();
    expect(
      formatRecordCardDatetime({
        id: "r1",
        groupId: "g1",
        userId: "u1",
        studyDatetime,
        title: "t",
        durationMinutes: null,
        createdAt,
        updatedAt: createdAt,
        reactions: [],
      }),
    ).toBe("2026年12月28日(月) 15:51");
  });

  it("formatRecordCardDatetime shows overflow range when duration is set", () => {
    const studyDatetime = new Date(2026, 11, 28, 23, 30).toISOString();
    const createdAt = new Date(2026, 11, 28, 15, 51).toISOString();
    expect(
      formatRecordCardDatetime({
        id: "r1",
        groupId: "g1",
        userId: "u1",
        studyDatetime,
        title: "t",
        durationMinutes: 90,
        createdAt,
        updatedAt: createdAt,
        reactions: [],
      }),
    ).toBe("2026年12月28日(月) 23:30-翌1:00");
  });

  it("shouldShowDurationBadge requires positive duration", () => {
    const createdAt = new Date(2026, 11, 28, 15, 51).toISOString();
    const base = {
      id: "r1",
      groupId: "g1",
      userId: "u1",
      studyDatetime: createdAt,
      title: "t",
      createdAt,
      updatedAt: createdAt,
      reactions: [],
    };
    expect(
      shouldShowDurationBadge({
        ...base,
        durationMinutes: null,
      }),
    ).toBe(false);
    expect(
      shouldShowDurationBadge({
        ...base,
        durationMinutes: 10,
      }),
    ).toBe(true);
  });

  it("durationFromStartAndEndClock treats equal clocks as zero", () => {
    expect(durationFromStartAndEndClock(12, 0, 12, 0)).toBe(0);
  });

  it("durationFromStartAndEndClock adds 24h when end is before start", () => {
    expect(durationFromStartAndEndClock(23, 30, 1, 0)).toBe(90);
  });

  it("durationFromStartAndEndClock allows one-minute steps", () => {
    expect(durationFromStartAndEndClock(10, 0, 10, 1)).toBe(1);
  });

  it("durationFromStartAndEndClock does not span a full day", () => {
    expect(durationFromStartAndEndClock(0, 0, 0, 0)).toBe(0);
    expect(durationFromStartAndEndClock(0, 0, 23, 59)).toBe(1439);
  });

  it("durationFromStartAndEndClock allows 12 hours without clamping", () => {
    expect(durationFromStartAndEndClock(0, 0, 12, 0)).toBe(720);
  });

  it("clampDurationDraft keeps zero and clamps to max", () => {
    expect(clampDurationDraft(0, -5)).toBe(0);
    expect(clampDurationDraft(0, 5)).toBe(5);
    expect(clampDurationDraft(1430, 10)).toBe(1439);
    expect(clampDurationDraft(1439, 5)).toBe(1439);
  });

  it("hasFutureStudyDatetimeInput detects future start date only", () => {
    const today = new Date(2026, 7, 10, 15, 0);
    expect(
      hasFutureStudyDatetimeInput("2026-08-11T09:00", null, today),
    ).toBe(true);
    expect(
      hasFutureStudyDatetimeInput("2026-08-10T23:00", null, today),
    ).toBe(false);
    expect(hasFutureStudyDatetimeInput("", null, today)).toBe(false);
  });

  it("hasFutureStudyDatetimeInput detects end date on the next calendar day", () => {
    const today = new Date(2026, 7, 10, 15, 0);
    expect(
      hasFutureStudyDatetimeInput("2026-08-10T23:00", 120, today),
    ).toBe(true);
    expect(
      hasFutureStudyDatetimeInput("2026-08-09T23:00", 120, today),
    ).toBe(false);
  });

  it("FUTURE_STUDY_DATETIME_WARNING is stable copy", () => {
    expect(FUTURE_STUDY_DATETIME_WARNING).toBe("未来の日時が入力されています");
  });

  it("buildRecordFormSource clears duration when datetime is unset", () => {
    expect(
      buildRecordFormSource({
        studyDatetime: "",
        title: "x",
        memo: "",
        durationMinutes: 30,
      }),
    ).toEqual({
      studyDatetime: null,
      title: "x",
      memo: undefined,
      durationMinutes: null,
    });
  });

  it("buildRecordFormSource keeps a blank title for the form schema", () => {
    expect(
      buildRecordFormSource({
        studyDatetime: "",
        title: "   ",
        memo: "",
        durationMinutes: null,
      }),
    ).toEqual({
      studyDatetime: null,
      title: "",
      memo: undefined,
      durationMinutes: null,
    });
  });

  it("buildRecordFormSource keeps a datetime-local value for the form schema", () => {
    const source = buildRecordFormSource({
      studyDatetime: "2026-08-01T12:00",
      title: "  数学  ",
      memo: "   ",
      durationMinutes: 30,
    });
    expect(source).toEqual({
      studyDatetime: "2026-08-01T12:00",
      title: "数学",
      memo: undefined,
      durationMinutes: 30,
    });
    const parsed = CreateRecordFormSchema.safeParse(source);
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.studyDatetime).toMatch(/^\d{4}-\d{2}-\d{2}T.+Z$/);
    expect(parsed.data.durationMinutes).toBe(30);
  });

  it("CreateRecordFormSchema rejects a datetime-local value it cannot convert", () => {
    const parsed = CreateRecordFormSchema.safeParse(
      buildRecordFormSource({
        studyDatetime: "T15:58",
        title: "x",
        memo: "",
        durationMinutes: null,
      }),
    );
    expect(parsed.success).toBe(false);
  });

  it("buildRecordFormSource keeps a preserved ISO until the dialog commits", () => {
    const iso = new Date(2026, 7, 1, 9, 2, 17).toISOString();
    const source = buildRecordFormSource({
      studyDatetime: toDatetimeLocalString(iso),
      preservedStudyDatetime: iso,
      title: "x",
      memo: "",
      durationMinutes: null,
    });
    expect(source.studyDatetime).toBe(iso);
    expect(parseDatetimeLocalToIso(toDatetimeLocalString(iso))).not.toBe(iso);
    const parsed = CreateRecordFormSchema.safeParse(source);
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.studyDatetime).toBe(iso);
  });

  it("CreateRecordFormSchema allows datetime without duration", () => {
    const parsed = CreateRecordFormSchema.safeParse(
      buildRecordFormSource({
        studyDatetime: "2026-08-01T12:00",
        title: "x",
        memo: "",
        durationMinutes: null,
      }),
    );
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data).toEqual({
      studyDatetime: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.+Z$/),
      title: "x",
      memo: undefined,
      durationMinutes: null,
    });
  });

  it("CreateRecordFormSchema rejects zero duration", () => {
    const source = buildRecordFormSource({
      studyDatetime: "2026-08-01T12:00",
      title: "x",
      memo: "",
      durationMinutes: 0,
    });
    expect(source.durationMinutes).toBe(0);
    expect(
      CreateRecordFormSchema.safeParse(source).success,
    ).toBe(false);
  });

  it("isRecordDateString rejects invalid calendar dates", () => {
    expect(isRecordDateString("2026-02-31")).toBe(false);
    expect(isRecordDateString("2026-13-01")).toBe(false);
    expect(isRecordDateString("2026-00-10")).toBe(false);
    expect(isRecordDateString("2026-8-1")).toBe(false);
  });

  it("isRecordDateString accepts valid leap days only on leap years", () => {
    expect(isRecordDateString("2028-02-29")).toBe(true);
    expect(isRecordDateString("2027-02-29")).toBe(false);
  });

  it("parseRecordDatetime rejects invalid dates and trailing segments", () => {
    expect(parseRecordDatetime("2026-02-31T10:00")).toBeNull();
    expect(parseRecordDatetime("2026-08-10T10:60")).toBeNull();
    expect(parseRecordDatetime("2026-08-10T10:00:00")).toBeNull();
    expect(parseRecordDatetime("2026-8-1T10:00")).toBeNull();
  });

  it("UpdateRecordFormSchema enforces title and memo length limits", () => {
    const titleOk = "a".repeat(RECORD_TITLE_MAX);
    const titleNg = "a".repeat(RECORD_TITLE_MAX + 1);
    const memoOk = "m".repeat(RECORD_MEMO_MAX);
    const memoNg = "m".repeat(RECORD_MEMO_MAX + 1);

    expect(
      UpdateRecordFormSchema.safeParse(
        buildRecordFormSource({
          studyDatetime: "2026-08-01T12:00",
          title: titleOk,
          memo: memoOk,
          durationMinutes: null,
        }),
      ).success,
    ).toBe(true);
    expect(
      UpdateRecordFormSchema.safeParse(
        buildRecordFormSource({
          studyDatetime: "2026-08-01T12:00",
          title: titleNg,
          memo: "",
          durationMinutes: null,
        }),
      ).success,
    ).toBe(false);
    expect(
      UpdateRecordFormSchema.safeParse(
        buildRecordFormSource({
          studyDatetime: "2026-08-01T12:00",
          title: "x",
          memo: memoNg,
          durationMinutes: null,
        }),
      ).success,
    ).toBe(false);
  });

  it("UpdateRecordFormSchema rejects empty title after trim", () => {
    expect(
      UpdateRecordFormSchema.safeParse(
        buildRecordFormSource({
          studyDatetime: "2026-08-01T12:00",
          title: "",
          memo: "",
          durationMinutes: null,
        }),
      ).success,
    ).toBe(false);
    expect(
      UpdateRecordFormSchema.safeParse(
        buildRecordFormSource({
          studyDatetime: "2026-08-01T12:00",
          title: "   ",
          memo: "",
          durationMinutes: null,
        }),
      ).success,
    ).toBe(false);
  });

  it("UpdateRecordFormSchema enforces durationMinutes boundaries", () => {
    const base = {
      studyDatetime: "2026-08-01T12:00",
      title: "x",
      memo: "",
    };
    expect(
      UpdateRecordFormSchema.safeParse(
        buildRecordFormSource({ ...base, durationMinutes: 5 }),
      ).success,
    ).toBe(true);
    expect(
      UpdateRecordFormSchema.safeParse(
        buildRecordFormSource({ ...base, durationMinutes: 1439 }),
      ).success,
    ).toBe(true);
    expect(
      UpdateRecordFormSchema.safeParse(
        buildRecordFormSource({ ...base, durationMinutes: 1440 }),
      ).success,
    ).toBe(false);
    expect(
      UpdateRecordFormSchema.safeParse(
        buildRecordFormSource({ ...base, durationMinutes: 7 }),
      ).success,
    ).toBe(true);
    expect(
      UpdateRecordFormSchema.safeParse(
        buildRecordFormSource({ ...base, durationMinutes: 0 }),
      ).success,
    ).toBe(false);
  });

  it("UpdateRecordFormSchema rejects duration without studyDatetime", () => {
    expect(
      UpdateRecordFormSchema.safeParse({
        studyDatetime: null,
        title: "x",
        memo: undefined,
        durationMinutes: 30,
      }).success,
    ).toBe(false);
  });
});
