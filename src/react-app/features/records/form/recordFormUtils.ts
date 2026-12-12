/**
 * 学習記録フォームの日時変換・ペイロード組み立て（コンポーネント非依存）。
 */
import { z } from "zod";
import {
  CreateStudyRecordRequestSchema,
  DURATION_MINUTES_MAX,
  UpdateStudyRecordRequestSchema,
} from "@shared/schemas";
import type { StudyRecord } from "@shared/schemas";
import { applyClockMinuteSnap } from "./analogClockUtils";

/** アナログ時計 UI の学習時間（分）。API 上限とは別。 */
export const ANALOG_DURATION_MIN_OK = 5;
export const ANALOG_DURATION_MAX = 1435;
/** スクロール入力で時間帯を確定するときの最小学習時間（分）。 */
export const SCROLL_DURATION_MIN_OK = 1;

export const FUTURE_STUDY_DATETIME_WARNING = "未来の日時が入力されています";

export interface RecordFormValues {
  /** ダイアログ用のローカル日時（YYYY-MM-DDTHH:mm）。空は未指定。 */
  studyDatetime: string;
  /**
   * ダイアログで確定するまで維持する元の ISO。
   * 設定中は studyDatetime を再変換せず、この値を送る。
   */
  preservedStudyDatetime?: string | null;
  title: string;
  memo: string;
  durationMinutes: number | null;
}

export interface RecordDatetimeParts {
  date: string;
  hour: number;
  minute: number;
}

const WEEKDAY_LABELS = ["日", "月", "火", "水", "木", "金", "土"] as const;

/** datetime-local 入力値を ISO 文字列に変換。不正なら null。 */
export function parseDatetimeLocalToIso(datetimeLocal: string): string | null {
  if (!datetimeLocal) return null;
  const parsed = new Date(datetimeLocal);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

function partsFromDate(date: Date): RecordDatetimeParts {
  return {
    date: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`,
    hour: date.getHours(),
    minute: date.getMinutes(),
  };
}

/** ISO 日時を datetime-local 用のローカル文字列に変換。 */
export function toDatetimeLocalString(
  iso: string,
  options?: { snapMinutes?: boolean },
): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const snap = options?.snapMinutes ?? true;
  const normalized = snap ? applyClockMinuteSnap(date) : date;
  const parts = partsFromDate(normalized);
  return formatRecordDatetime(parts.date, parts.hour, parts.minute);
}

export function nowRecordDatetimeParts(): RecordDatetimeParts {
  return partsFromDate(applyClockMinuteSnap(new Date()));
}

export function isRecordDateString(date: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(year, month - 1, day);
  return (
    parsed.getFullYear() === year &&
    parsed.getMonth() === month - 1 &&
    parsed.getDate() === day
  );
}

/** YYYY-MM-DD をローカル日付に変換（UTC ずれを避ける）。 */
export function recordDateStringToLocalDate(date: string): Date {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day);
}

/** ローカル日付を YYYY-MM-DD に変換。 */
export function localDateToRecordDateString(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function parseRecordDatetime(
  datetimeLocal: string,
): RecordDatetimeParts | null {
  if (!datetimeLocal) return null;
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(datetimeLocal);
  if (!match) return null;
  const hour = Number(match[2]);
  const minute = Number(match[3]);
  if (
    !isRecordDateString(match[1]) ||
    !Number.isInteger(hour) ||
    !Number.isInteger(minute) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return null;
  }
  return { date: match[1], hour, minute };
}

export function formatRecordDatetime(
  date: string,
  hour: number,
  minute: number,
): string {
  return `${date}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function formatDurationMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest}分`;
  if (rest === 0) return `${hours}時間`;
  return `${hours}時間${rest}分`;
}

export type DurationBadgeTier =
  "under1h" | "h1to3" | "h3to5" | "h5to10" | "h10plus";

/** 学習時間バッジの段階（半開区間）。 */
export function getDurationBadgeTier(minutes: number): DurationBadgeTier {
  if (minutes < 60) return "under1h";
  if (minutes < 180) return "h1to3";
  if (minutes < 300) return "h3to5";
  if (minutes < 600) return "h5to10";
  return "h10plus";
}

export const DURATION_BADGE_TIER_CLASS: Record<DurationBadgeTier, string> = {
  under1h: "bg-duration-badge-under1h text-duration-badge-under1h-foreground",
  h1to3: "bg-duration-badge-h1to3 text-duration-badge-h1to3-foreground",
  h3to5: "bg-duration-badge-h3to5 text-duration-badge-h3to5-foreground",
  h5to10: "bg-duration-badge-h5to10 text-duration-badge-h5to10-foreground",
  h10plus: "bg-duration-badge-h10plus text-duration-badge-h10plus-foreground",
};

/** 時刻表示（時はゼロ埋めなし、分は 2 桁）。 */
export function formatClockTime(hour: number, minute: number): string {
  return `${hour}:${String(minute).padStart(2, "0")}`;
}

/** 終了時刻表示。日付をまたぐときは先頭に「翌」を付ける。 */
export function formatEndClockLabel(
  displayHour: number,
  displayMinute: number,
): string {
  if (displayHour >= 24) {
    return `翌${formatClockTime(displayHour % 24, displayMinute)}`;
  }
  return formatClockTime(displayHour, displayMinute);
}

export function endClockSpansNextDay(displayHour: number): boolean {
  return displayHour >= 24;
}

export function clockTimeInputValue(hour: number, minute: number): string {
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function parseClockTimeInputValue(
  value: string,
): { hour: number; minute: number } | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (
    !Number.isInteger(hour) ||
    !Number.isInteger(minute) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return null;
  }
  return { hour, minute };
}

/** 日付 + 曜日（例: 2026年12月28日(月)）。 */
export function formatJaDateWithWeekday(date: Date): string {
  const weekday = WEEKDAY_LABELS[date.getDay()];
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日(${weekday})`;
}

export interface ClockEndDisplay {
  displayHour: number;
  displayMinute: number;
}

/** 開始時刻 + 学習時間から終了時刻（24h オーバーフロー表示）を算出。 */
export function addDurationToClock(
  startHour: number,
  startMinute: number,
  durationMinutes: number,
): ClockEndDisplay {
  const endAbsoluteMin = startHour * 60 + startMinute + durationMinutes;
  return {
    displayHour: Math.floor(endAbsoluteMin / 60),
    displayMinute: endAbsoluteMin % 60,
  };
}

/** 開始・終了時計（0–23）から学習時間（分）を算出。 */
export function durationFromStartAndEndClock(
  startH: number,
  startM: number,
  endClockH: number,
  endClockM: number,
): number {
  if (startH === endClockH && startM === endClockM) return 0;
  const startMin = startH * 60 + startM;
  let endMin = endClockH * 60 + endClockM;
  if (endMin < startMin) endMin += 24 * 60;
  const duration = endMin - startMin;
  return Math.min(duration, DURATION_MINUTES_MAX);
}

export const STUDY_DURATION_HELP_TEXT = "学習日時の終了時刻と連動します";

/** 学習時間ドラフトの加減算（0..max、0 は null にしない）。 */
export function clampDurationDraft(
  current: number,
  delta: number,
  max: number = DURATION_MINUTES_MAX,
): number {
  return Math.min(Math.max(current + delta, 0), max);
}

/** ローカル日付で、開始または終了日が今日より後なら true（未設定は false）。 */
export function hasFutureStudyDatetimeInput(
  studyDatetimeLocal: string,
  durationMinutes: number | null,
  now: Date = new Date(),
): boolean {
  if (!studyDatetimeLocal) return false;
  const parsed = parseRecordDatetime(studyDatetimeLocal);
  if (!parsed) return false;
  const today = localDateToRecordDateString(now);
  if (parsed.date > today) return true;
  if (durationMinutes == null || durationMinutes <= 0) return false;
  const end = addDurationToClock(parsed.hour, parsed.minute, durationMinutes);
  let endDate = parsed.date;
  if (end.displayHour >= 24) {
    const next = recordDateStringToLocalDate(parsed.date);
    next.setDate(next.getDate() + 1);
    endDate = localDateToRecordDateString(next);
  }
  return endDate > today;
}

/** 一覧・フォーム用の学習日時ラベル。 */
export function formatStudyDatetimeLabel(
  iso: string,
  durationMinutes: number | null,
): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const datePart = formatJaDateWithWeekday(date);
  const startPart = formatClockTime(date.getHours(), date.getMinutes());
  if (durationMinutes == null || durationMinutes <= 0) {
    return `${datePart} ${startPart}`;
  }
  const end = addDurationToClock(
    date.getHours(),
    date.getMinutes(),
    durationMinutes,
  );
  const endPart = formatEndClockLabel(end.displayHour, end.displayMinute);
  return `${datePart} ${startPart}-${endPart}`;
}

/** 記録カードの日時表示。 */
export function formatRecordCardDatetime(record: StudyRecord): string {
  return formatStudyDatetimeLabel(record.studyDatetime, record.durationMinutes);
}

/** 学習時間バッジを表示するか（duration が正の値）。 */
export function shouldShowDurationBadge(record: StudyRecord): boolean {
  return record.durationMinutes != null && record.durationMinutes > 0;
}

/** 未保存ガードが拾えるよう、フォームへ input イベントをバブリングする。 */
export function notifyFormInput(node: EventTarget | null): void {
  node?.dispatchEvent(new Event("input", { bubbles: true }));
}

/** フォーム値を画面スキーマの入力にする。preserved ISO の選択と、空日時の学習時間クリアだけを行う。 */
export function buildRecordFormSource(values: RecordFormValues): {
  studyDatetime: string | null;
  title: string;
  memo: string | undefined;
  durationMinutes: number | null;
} {
  const title = values.title.trim();
  const memo = values.memo.trim();
  const memoField = memo ? memo : undefined;

  if (!values.studyDatetime) {
    return {
      studyDatetime: null,
      title,
      memo: memoField,
      durationMinutes: null,
    };
  }

  if (values.preservedStudyDatetime) {
    return {
      studyDatetime: values.preservedStudyDatetime,
      title,
      memo: memoField,
      durationMinutes: values.durationMinutes,
    };
  }

  return {
    studyDatetime: values.studyDatetime,
    title,
    memo: memoField,
    durationMinutes: values.durationMinutes,
  };
}

const RecordFormSourceSchema = z
  .object({
    studyDatetime: z.string().nullable(),
    title: z.string(),
    memo: z.string().optional(),
    durationMinutes: z.number().nullable().optional(),
  })
  .transform((data, ctx) => {
    if (data.studyDatetime == null || data.studyDatetime === "") {
      return { ...data, studyDatetime: null };
    }
    if (z.iso.datetime().safeParse(data.studyDatetime).success) {
      return data;
    }
    const studyDatetime = parseDatetimeLocalToIso(data.studyDatetime);
    if (!parseRecordDatetime(data.studyDatetime) || !studyDatetime) {
      ctx.addIssue({
        code: "custom",
        path: ["studyDatetime"],
        message: "invalid_study_datetime",
      });
      return z.NEVER;
    }
    return { ...data, studyDatetime };
  });

/** 投稿フォーム。datetime-local を ISO にしてから作成リクエスト契約を通す。 */
export const CreateRecordFormSchema = RecordFormSourceSchema.pipe(
  CreateStudyRecordRequestSchema,
);

/** 編集フォーム。datetime-local を ISO にしてから更新リクエスト契約を通す。 */
export const UpdateRecordFormSchema = RecordFormSourceSchema.pipe(
  UpdateStudyRecordRequestSchema,
);
