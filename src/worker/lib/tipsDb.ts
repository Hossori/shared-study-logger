/**
 * Daily tips の D1 アクセス。
 * prompt / 生成結果 / 日次ロックの読み書きをまとめる。
 */
import type { DailyTip, DailyTipStatus, TipPrompt } from "@shared/schemas";
import { formatJstDate } from "@shared/tips";

export const TIPS_ENABLED_PROMPT_LIMIT = 3;
export const TIPS_DAILY_UNREAD_TARGET = 3;
export const TIPS_ARCHIVE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
export const TIPS_RECENT_TITLE_LIMIT = 20;

export interface TipPromptRow {
  id: string;
  user_id: string;
  title: string;
  prompt: string;
  enabled: number;
  created_at: string;
  updated_at: string;
}

export interface DailyTipRow {
  id: string;
  user_id: string;
  prompt_id: string | null;
  title: string;
  body: string;
  status: string;
  read_at: string | null;
  saved_at: string | null;
  created_at: string;
}

export interface TipPromptGenerationState {
  unreadCount: number;
  lockedToday: boolean;
}

function toDailyTipStatus(value: string): DailyTipStatus {
  if (value === "unread" || value === "read" || value === "saved") {
    return value;
  }
  throw new Error(`invalid_daily_tip_status:${value}`);
}

export function toDailyTip(row: DailyTipRow): DailyTip {
  return {
    id: row.id,
    promptId: row.prompt_id,
    title: row.title,
    body: row.body,
    status: toDailyTipStatus(row.status),
    readAt: row.read_at,
    savedAt: row.saved_at,
    createdAt: row.created_at,
  };
}

export function archiveCutoffIso(now: Date = new Date()): string {
  return new Date(now.getTime() - TIPS_ARCHIVE_RETENTION_MS).toISOString();
}

export function currentJstDate(now: Date = new Date()): string {
  const jstDate = formatJstDate(now);
  if (!jstDate) {
    throw new Error("invalid_jst_date");
  }
  return jstDate;
}

export async function countEnabledTipPrompts(
  db: D1Database,
  userId: string,
): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS count
       FROM tip_prompts
       WHERE user_id = ? AND enabled = 1`,
    )
    .bind(userId)
    .first<{ count: number }>();
  return Number(row?.count ?? 0);
}

export async function getTipPromptRow(
  db: D1Database,
  promptId: string,
): Promise<TipPromptRow | null> {
  return db
    .prepare(
      `SELECT id, user_id, title, prompt, enabled, created_at, updated_at
       FROM tip_prompts
       WHERE id = ?`,
    )
    .bind(promptId)
    .first<TipPromptRow>();
}

export async function getOwnedEnabledTipPrompt(
  db: D1Database,
  userId: string,
  promptId: string,
): Promise<TipPromptRow | null> {
  const row = await getTipPromptRow(db, promptId);
  if (!row || row.user_id !== userId || Number(row.enabled) !== 1) {
    return null;
  }
  return row;
}

export async function getPromptGenerationState(
  db: D1Database,
  promptId: string,
  jstDate: string,
): Promise<TipPromptGenerationState> {
  const unread = await db
    .prepare(
      `SELECT COUNT(*) AS count
       FROM daily_tips
       WHERE prompt_id = ? AND status = 'unread'`,
    )
    .bind(promptId)
    .first<{ count: number }>();
  const lock = await db
    .prepare(
      `SELECT prompt_id
       FROM tip_generation_locks
       WHERE prompt_id = ? AND jst_date = ?`,
    )
    .bind(promptId, jstDate)
    .first<{ prompt_id: string }>();

  return {
    unreadCount: Number(unread?.count ?? 0),
    lockedToday: Boolean(lock),
  };
}

export function toTipPrompt(
  row: TipPromptRow,
  state: TipPromptGenerationState,
): TipPrompt {
  const enabled = Number(row.enabled) === 1;
  return {
    id: row.id,
    title: row.title,
    prompt: row.prompt,
    enabled,
    unreadCount: state.unreadCount,
    lockedToday: state.lockedToday,
    canRetry:
      enabled &&
      !state.lockedToday &&
      state.unreadCount < TIPS_DAILY_UNREAD_TARGET,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listEnabledTipPrompts(
  db: D1Database,
  userId: string,
  jstDate: string,
): Promise<TipPrompt[]> {
  const { results } = await db
    .prepare(
      `SELECT id, user_id, title, prompt, enabled, created_at, updated_at
       FROM tip_prompts
       WHERE user_id = ? AND enabled = 1
       ORDER BY created_at ASC, id ASC`,
    )
    .bind(userId)
    .all<TipPromptRow>();

  const prompts: TipPrompt[] = [];
  for (const row of results ?? []) {
    const state = await getPromptGenerationState(db, row.id, jstDate);
    prompts.push(toTipPrompt(row, state));
  }
  return prompts;
}

export async function getEnabledTipPromptForUser(
  db: D1Database,
  userId: string,
  promptId: string,
  jstDate: string,
): Promise<TipPrompt | null> {
  const row = await getOwnedEnabledTipPrompt(db, userId, promptId);
  if (!row) {
    return null;
  }
  const state = await getPromptGenerationState(db, row.id, jstDate);
  return toTipPrompt(row, state);
}

export async function createTipPrompt(
  db: D1Database,
  input: {
    id: string;
    userId: string;
    title: string;
    prompt: string;
  },
): Promise<TipPromptRow> {
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO tip_prompts
        (id, user_id, title, prompt, enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, ?, ?)`,
    )
    .bind(input.id, input.userId, input.title, input.prompt, now, now)
    .run();

  const row = await getTipPromptRow(db, input.id);
  if (!row) {
    throw new Error("failed_to_create_tip_prompt");
  }
  return row;
}

export async function updateTipPrompt(
  db: D1Database,
  promptId: string,
  input: { title?: string; prompt?: string },
): Promise<TipPromptRow | null> {
  const existing = await getTipPromptRow(db, promptId);
  if (!existing) {
    return null;
  }

  const now = new Date().toISOString();
  await db
    .prepare(
      `UPDATE tip_prompts
       SET title = ?, prompt = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(
      input.title ?? existing.title,
      input.prompt ?? existing.prompt,
      now,
      promptId,
    )
    .run();

  return getTipPromptRow(db, promptId);
}

export async function disableTipPromptAndPurgeVisibleTips(
  db: D1Database,
  userId: string,
  promptId: string,
  now: Date = new Date(),
): Promise<boolean> {
  const existing = await getOwnedEnabledTipPrompt(db, userId, promptId);
  if (!existing) {
    return false;
  }

  const updatedAt = now.toISOString();
  const cutoff = archiveCutoffIso(now);
  await db.batch([
    db
      .prepare(
        `UPDATE tip_prompts
         SET enabled = 0, updated_at = ?
         WHERE id = ? AND user_id = ? AND enabled = 1`,
      )
      .bind(updatedAt, promptId, userId),
    db
      .prepare(
        `DELETE FROM daily_tips
         WHERE prompt_id = ? AND user_id = ?
           AND (
             status = 'unread'
             OR (status = 'read' AND read_at IS NOT NULL AND read_at >= ?)
           )`,
      )
      .bind(promptId, userId, cutoff),
  ]);
  return true;
}

export async function listDailyTipsByStatus(
  db: D1Database,
  userId: string,
  status: DailyTipStatus,
): Promise<DailyTip[]> {
  const { results } = await db
    .prepare(
      `SELECT id, user_id, prompt_id, title, body, status, read_at, saved_at, created_at
       FROM daily_tips
       WHERE user_id = ? AND status = ?
       ORDER BY created_at DESC, id DESC`,
    )
    .bind(userId, status)
    .all<DailyTipRow>();
  return (results ?? []).map(toDailyTip);
}

export async function getOwnedDailyTip(
  db: D1Database,
  userId: string,
  tipId: string,
): Promise<DailyTipRow | null> {
  const row = await db
    .prepare(
      `SELECT id, user_id, prompt_id, title, body, status, read_at, saved_at, created_at
       FROM daily_tips
       WHERE id = ?`,
    )
    .bind(tipId)
    .first<DailyTipRow>();
  if (!row || row.user_id !== userId) {
    return null;
  }
  return row;
}

export async function markDailyTipRead(
  db: D1Database,
  tipId: string,
  now: Date = new Date(),
): Promise<DailyTip | null> {
  const readAt = now.toISOString();
  const result = await db
    .prepare(
      `UPDATE daily_tips
       SET status = 'read', read_at = ?
       WHERE id = ? AND status = 'unread'`,
    )
    .bind(readAt, tipId)
    .run();
  if ((result.meta.changes ?? 0) === 0) {
    return null;
  }
  const row = await db
    .prepare(
      `SELECT id, user_id, prompt_id, title, body, status, read_at, saved_at, created_at
       FROM daily_tips WHERE id = ?`,
    )
    .bind(tipId)
    .first<DailyTipRow>();
  return row ? toDailyTip(row) : null;
}

export async function saveDailyTip(
  db: D1Database,
  tipId: string,
  now: Date = new Date(),
): Promise<DailyTip | null> {
  const savedAt = now.toISOString();
  const result = await db
    .prepare(
      `UPDATE daily_tips
       SET status = 'saved',
           saved_at = ?,
           read_at = COALESCE(read_at, ?)
       WHERE id = ? AND status IN ('unread', 'read')`,
    )
    .bind(savedAt, savedAt, tipId)
    .run();
  if ((result.meta.changes ?? 0) === 0) {
    return null;
  }
  const row = await db
    .prepare(
      `SELECT id, user_id, prompt_id, title, body, status, read_at, saved_at, created_at
       FROM daily_tips WHERE id = ?`,
    )
    .bind(tipId)
    .first<DailyTipRow>();
  return row ? toDailyTip(row) : null;
}

export async function unsaveDailyTip(
  db: D1Database,
  tipId: string,
  now: Date = new Date(),
): Promise<DailyTip | null> {
  const readAt = now.toISOString();
  const result = await db
    .prepare(
      `UPDATE daily_tips
       SET status = 'read', saved_at = NULL, read_at = ?
       WHERE id = ? AND status = 'saved'`,
    )
    .bind(readAt, tipId)
    .run();
  if ((result.meta.changes ?? 0) === 0) {
    return null;
  }
  const row = await db
    .prepare(
      `SELECT id, user_id, prompt_id, title, body, status, read_at, saved_at, created_at
       FROM daily_tips WHERE id = ?`,
    )
    .bind(tipId)
    .first<DailyTipRow>();
  return row ? toDailyTip(row) : null;
}

export async function listPromptTipsForDuplicateCheck(
  db: D1Database,
  promptId: string,
): Promise<Array<{ title: string; body: string }>> {
  const { results } = await db
    .prepare(
      `SELECT title, body
       FROM daily_tips
       WHERE prompt_id = ?
       ORDER BY created_at DESC, id DESC`,
    )
    .bind(promptId)
    .all<{ title: string; body: string }>();
  return results ?? [];
}

export async function insertGeneratedTips(
  db: D1Database,
  input: {
    userId: string;
    promptId: string;
    tips: Array<{ title: string; body: string }>;
    createdAt?: string;
  },
): Promise<void> {
  if (input.tips.length === 0) {
    return;
  }
  const createdAt = input.createdAt ?? new Date().toISOString();
  await db.batch(
    input.tips.map((tip) =>
      db
        .prepare(
          `INSERT INTO daily_tips
            (id, user_id, prompt_id, title, body, status, read_at, saved_at, created_at)
           VALUES (?, ?, ?, ?, ?, 'unread', NULL, NULL, ?)`,
        )
        .bind(
          crypto.randomUUID(),
          input.userId,
          input.promptId,
          tip.title,
          tip.body,
          createdAt,
        ),
    ),
  );
}

export async function insertTipGenerationLock(
  db: D1Database,
  promptId: string,
  jstDate: string,
): Promise<void> {
  await db
    .prepare(
      `INSERT OR IGNORE INTO tip_generation_locks (prompt_id, jst_date, created_at)
       VALUES (?, ?, ?)`,
    )
    .bind(promptId, jstDate, new Date().toISOString())
    .run();
}

export async function hasTipGenerationLock(
  db: D1Database,
  promptId: string,
  jstDate: string,
): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT prompt_id
       FROM tip_generation_locks
       WHERE prompt_id = ? AND jst_date = ?`,
    )
    .bind(promptId, jstDate)
    .first<{ prompt_id: string }>();
  return Boolean(row);
}

export async function purgeExpiredReadTips(
  db: D1Database,
  now: Date = new Date(),
): Promise<void> {
  await db
    .prepare(
      `DELETE FROM daily_tips
       WHERE status = 'read'
         AND read_at IS NOT NULL
         AND read_at < ?`,
    )
    .bind(archiveCutoffIso(now))
    .run();
}

export async function listPromptsNeedingGeneration(
  db: D1Database,
  jstDate: string,
): Promise<Array<{ promptId: string; userId: string }>> {
  const { results } = await db
    .prepare(
      `SELECT p.id AS prompt_id, p.user_id AS user_id
       FROM tip_prompts p
       WHERE p.enabled = 1
         AND NOT EXISTS (
           SELECT 1 FROM tip_generation_locks l
           WHERE l.prompt_id = p.id AND l.jst_date = ?
         )
         AND (
           SELECT COUNT(*) FROM daily_tips t
           WHERE t.prompt_id = p.id AND t.status = 'unread'
         ) < ?`,
    )
    .bind(jstDate, TIPS_DAILY_UNREAD_TARGET)
    .all<{ prompt_id: string; user_id: string }>();

  return (results ?? []).map((row) => ({
    promptId: row.prompt_id,
    userId: row.user_id,
  }));
}
