/**
 * デイリーインプット再試行の可否と enqueue（D1 の書き込みは generation フラグのみ）。
 */
import { isDailyInputTopicRetryAllowed } from "@shared/daily-input-lifecycle";
import type { DailyInputTopicRow } from "./dailyInputDb";
import {
  getOwnedEnabledDailyInputTopic,
  isDailyInputGenerationInProgress,
  setDailyInputGenerationNeedsRetry,
} from "./dailyInputDb";
import {
  enqueueDailyInputGeneration,
  type DailyInputQueueMessage,
} from "./dailyInputGeneration";

function topicRetryEligible(row: DailyInputTopicRow): boolean {
  return isDailyInputTopicRetryAllowed({
    enabled: Number(row.enabled) === 1,
    generationNeedsRetry: Number(row.generation_needs_retry) === 1,
  });
}

export type DailyInputRetryRejectReason =
  | "not_found"
  | "generation_in_progress"
  | "not_retryable";

export type DailyInputRetryEnqueueResult =
  | { ok: true }
  | { ok: false; reason: DailyInputRetryRejectReason };

export async function resolveDailyInputTopicRetry(
  db: D1Database,
  userId: string,
  topicId: string,
): Promise<
  | { ok: true; row: DailyInputTopicRow }
  | { ok: false; reason: DailyInputRetryRejectReason }
> {
  const row = await getOwnedEnabledDailyInputTopic(db, userId, topicId);
  if (!row) {
    return { ok: false, reason: "not_found" };
  }
  if (isDailyInputGenerationInProgress(row)) {
    return { ok: false, reason: "generation_in_progress" };
  }
  if (!topicRetryEligible(row)) {
    return { ok: false, reason: "not_retryable" };
  }
  return { ok: true, row };
}

export async function enqueueDailyInputTopicRetry(
  env: { DB: D1Database; DAILY_INPUT_QUEUE: Queue },
  message: DailyInputQueueMessage,
): Promise<void> {
  await enqueueDailyInputGeneration(env, message);
}

export async function markDailyInputRetryEnqueueFailed(
  db: D1Database,
  topicId: string,
): Promise<void> {
  await setDailyInputGenerationNeedsRetry(db, topicId, true);
}