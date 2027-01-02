/**
 * デイリーインプットの D1 アクセス。
 * トピック / 生成物 / 日次ロックの読み書きをまとめる。
 */
import type {
  DailyInput,
  DailyInputStatus,
  DailyInputTopic,
} from "@shared/schemas";
import {
  DAILY_INPUT_MAX_ENABLED_TOPICS,
  DAILY_INPUT_UNREAD_SET_SIZE,
  formatJstDate,
} from "@shared/daily-input";
import { dailyInputTopicDetailSetSql } from "@shared/daily-input-lifecycle";

export { DAILY_INPUT_MAX_ENABLED_TOPICS as DAILY_INPUT_ENABLED_TOPIC_LIMIT };
export { DAILY_INPUT_UNREAD_SET_SIZE as DAILY_INPUT_CURRENT_SET_TARGET };
export const DAILY_INPUT_ARCHIVE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
export const DAILY_INPUT_RECENT_TITLE_LIMIT = 20;

export interface DailyInputTopicRow {
  id: string;
  user_id: string;
  title: string;
  content: string;
  enabled: number;
  generation_needs_retry: number;
  generation_in_progress: number;
  created_at: string;
  updated_at: string;
}

export interface DailyInputRow {
  id: string;
  user_id: string;
  topic_id: string | null;
  title: string;
  body: string;
  status: string;
  read_at: string | null;
  saved_at: string | null;
  archived_at: string | null;
  created_at: string;
}

export interface TopicGenerationState {
  currentCount: number;
  unreadCount: number;
  lockedToday: boolean;
  retryAllowed: boolean;
  generationInProgress: boolean;
}

function toDailyInputStatus(value: string): DailyInputStatus {
  if (
    value === "unread" ||
    value === "read" ||
    value === "archived" ||
    value === "saved"
  ) {
    return value;
  }
  throw new Error(`invalid_daily_input_status:${value}`);
}

export function toDailyInput(
  row: DailyInputRow,
  topicTitle?: string | null,
): DailyInput {
  return {
    id: row.id,
    topicId: row.topic_id,
    topicTitle: topicTitle ?? null,
    title: row.title,
    body: row.body,
    status: toDailyInputStatus(row.status),
    readAt: row.read_at,
    savedAt: row.saved_at,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
  };
}

export function archiveCutoffIso(now: Date = new Date()): string {
  return new Date(now.getTime() - DAILY_INPUT_ARCHIVE_RETENTION_MS).toISOString();
}

export function currentJstDate(now: Date = new Date()): string {
  const jstDate = formatJstDate(now);
  if (!jstDate) {
    throw new Error("invalid_jst_date");
  }
  return jstDate;
}

export async function countUnreadForTopic(
  db: D1Database,
  topicId: string,
): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS count
       FROM daily_inputs
       WHERE topic_id = ? AND status = 'unread'`,
    )
    .bind(topicId)
    .first<{ count: number }>();
  return Number(row?.count ?? 0);
}

async function countCurrentSetForTopic(
  db: D1Database,
  topicId: string,
): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS count
       FROM daily_inputs
       WHERE topic_id = ?
         AND ${dailyInputTopicDetailSetSql}`,
    )
    .bind(topicId)
    .first<{ count: number }>();
  return Number(row?.count ?? 0);
}

export async function countEnabledDailyInputTopics(
  db: D1Database,
  userId: string,
): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS count
       FROM daily_input_topics
       WHERE user_id = ? AND enabled = 1`,
    )
    .bind(userId)
    .first<{ count: number }>();
  return Number(row?.count ?? 0);
}

export async function getDailyInputTopicRow(
  db: D1Database,
  topicId: string,
): Promise<DailyInputTopicRow | null> {
  return db
    .prepare(
      `SELECT id, user_id, title, content, enabled, generation_needs_retry, generation_in_progress, created_at, updated_at
       FROM daily_input_topics
       WHERE id = ?`,
    )
    .bind(topicId)
    .first<DailyInputTopicRow>();
}

export async function getOwnedEnabledDailyInputTopic(
  db: D1Database,
  userId: string,
  topicId: string,
): Promise<DailyInputTopicRow | null> {
  const row = await getDailyInputTopicRow(db, topicId);
  if (!row || row.user_id !== userId || Number(row.enabled) !== 1) {
    return null;
  }
  return row;
}

export async function getOwnedDailyInputTopic(
  db: D1Database,
  userId: string,
  topicId: string,
): Promise<DailyInputTopicRow | null> {
  const row = await getDailyInputTopicRow(db, topicId);
  if (!row || row.user_id !== userId) {
    return null;
  }
  return row;
}

export async function setDailyInputGenerationNeedsRetry(
  db: D1Database,
  topicId: string,
  needsRetry: boolean,
): Promise<void> {
  await db
    .prepare(
      `UPDATE daily_input_topics
       SET generation_needs_retry = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(needsRetry ? 1 : 0, new Date().toISOString(), topicId)
    .run();
}

export async function clearDailyInputGenerationNeedsRetry(
  db: D1Database,
  topicId: string,
): Promise<void> {
  await setDailyInputGenerationNeedsRetry(db, topicId, false);
}

export function isDailyInputGenerationInProgress(
  row: DailyInputTopicRow,
): boolean {
  return Number(row.generation_in_progress) === 1;
}

export async function setDailyInputGenerationInProgress(
  db: D1Database,
  topicId: string,
  inProgress: boolean,
): Promise<void> {
  await db
    .prepare(
      `UPDATE daily_input_topics
       SET generation_in_progress = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(inProgress ? 1 : 0, new Date().toISOString(), topicId)
    .run();
}

export async function markDailyInputGenerationStarted(
  db: D1Database,
  topicId: string,
): Promise<void> {
  await setDailyInputGenerationInProgress(db, topicId, true);
}

export async function markDailyInputGenerationFinished(
  db: D1Database,
  topicId: string,
): Promise<void> {
  await setDailyInputGenerationInProgress(db, topicId, false);
}

export async function getTopicGenerationState(
  db: D1Database,
  topicId: string,
  jstDate: string,
): Promise<TopicGenerationState> {
  const row = await getDailyInputTopicRow(db, topicId);
  const currentCount = await countCurrentSetForTopic(db, topicId);
  const unreadCount = await countUnreadForTopic(db, topicId);
  const lock = await db
    .prepare(
      `SELECT topic_id
       FROM daily_input_generation_locks
       WHERE topic_id = ? AND jst_date = ?`,
    )
    .bind(topicId, jstDate)
    .first<{ topic_id: string }>();

  return {
    currentCount,
    unreadCount,
    lockedToday: Boolean(lock),
    retryAllowed: row
      ? Number(row.enabled) === 1 && Number(row.generation_needs_retry) === 1
      : false,
    generationInProgress: row ? isDailyInputGenerationInProgress(row) : false,
  };
}

export function toDailyInputTopic(
  row: DailyInputTopicRow,
  state: TopicGenerationState,
): DailyInputTopic {
  const enabled = Number(row.enabled) === 1;
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    enabled,
    currentCount: state.currentCount,
    lockedToday: state.lockedToday,
    canRetry: state.retryAllowed,
    generationInProgress: state.generationInProgress,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listEnabledDailyInputTopics(
  db: D1Database,
  userId: string,
  jstDate: string,
): Promise<DailyInputTopic[]> {
  const { results } = await db
    .prepare(
      `SELECT id, user_id, title, content, enabled, generation_needs_retry, generation_in_progress, created_at, updated_at
       FROM daily_input_topics
       WHERE user_id = ? AND enabled = 1
       ORDER BY created_at ASC, id ASC`,
    )
    .bind(userId)
    .all<DailyInputTopicRow>();

  const topics: DailyInputTopic[] = [];
  for (const row of results ?? []) {
    const state = await getTopicGenerationState(db, row.id, jstDate);
    topics.push(toDailyInputTopic(row, state));
  }
  return topics;
}

export async function listEnabledDailyInputTopicIds(
  db: D1Database,
): Promise<string[]> {
  const { results } = await db
    .prepare(`SELECT id FROM daily_input_topics WHERE enabled = 1`)
    .all<{ id: string }>();
  return (results ?? []).map((row) => row.id);
}

export async function getEnabledDailyInputTopicForUser(
  db: D1Database,
  userId: string,
  topicId: string,
  jstDate: string,
): Promise<DailyInputTopic | null> {
  const row = await getOwnedEnabledDailyInputTopic(db, userId, topicId);
  if (!row) {
    return null;
  }
  const state = await getTopicGenerationState(db, row.id, jstDate);
  return toDailyInputTopic(row, state);
}

export async function getDailyInputTopicForUser(
  db: D1Database,
  userId: string,
  topicId: string,
  jstDate: string,
): Promise<DailyInputTopic | null> {
  const row = await getOwnedDailyInputTopic(db, userId, topicId);
  if (!row) {
    return null;
  }
  const state = await getTopicGenerationState(db, row.id, jstDate);
  return toDailyInputTopic(row, state);
}

export async function createDailyInputTopic(
  db: D1Database,
  input: {
    id: string;
    userId: string;
    title: string;
    content: string;
  },
): Promise<DailyInputTopicRow> {
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO daily_input_topics
        (id, user_id, title, content, enabled, generation_needs_retry, generation_in_progress, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, 0, 0, ?, ?)`,
    )
    .bind(input.id, input.userId, input.title, input.content, now, now)
    .run();

  const row = await getDailyInputTopicRow(db, input.id);
  if (!row) {
    throw new Error("failed_to_create_daily_input_topic");
  }
  return row;
}

export async function updateDailyInputTopic(
  db: D1Database,
  topicId: string,
  input: { title?: string; content?: string },
): Promise<DailyInputTopicRow | null> {
  const existing = await getDailyInputTopicRow(db, topicId);
  if (!existing) {
    return null;
  }

  const now = new Date().toISOString();
  await db
    .prepare(
      `UPDATE daily_input_topics
       SET title = ?, content = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(
      input.title ?? existing.title,
      input.content ?? existing.content,
      now,
      topicId,
    )
    .run();

  return getDailyInputTopicRow(db, topicId);
}

export async function disableDailyInputTopicAndPurgeVisibleInputs(
  db: D1Database,
  userId: string,
  topicId: string,
  now: Date = new Date(),
): Promise<boolean> {
  const existing = await getOwnedEnabledDailyInputTopic(db, userId, topicId);
  if (!existing) {
    return false;
  }

  const updatedAt = now.toISOString();
  await db.batch([
    db
      .prepare(
        `UPDATE daily_input_topics
         SET enabled = 0, updated_at = ?
         WHERE id = ? AND user_id = ? AND enabled = 1`,
      )
      .bind(updatedAt, topicId, userId),
    db
      .prepare(
        `DELETE FROM daily_inputs
         WHERE topic_id = ? AND user_id = ?
           AND status != 'saved'`,
      )
      .bind(topicId, userId),
  ]);
  return true;
}

export async function listDailyInputsByStatus(
  db: D1Database,
  userId: string,
  status: DailyInputStatus,
  topicId?: string,
): Promise<DailyInput[]> {
  let sql = `SELECT i.id, i.user_id, i.topic_id, i.title, i.body, i.status,
                    i.read_at, i.saved_at, i.archived_at, i.created_at,
                    t.title AS topic_title
             FROM daily_inputs i
             LEFT JOIN daily_input_topics t ON t.id = i.topic_id
             WHERE i.user_id = ?`;
  const binds: unknown[] = [userId];

  sql += ` AND i.status = ?`;
  binds.push(status);

  if (topicId) {
    sql += ` AND i.topic_id = ?`;
    binds.push(topicId);
  }

  sql += ` ORDER BY i.created_at DESC, i.id DESC`;

  const { results } = await db.prepare(sql).bind(...binds).all<
    DailyInputRow & { topic_title: string | null }
  >();

  return (results ?? []).map((row) =>
    toDailyInput(row, row.topic_title),
  );
}

export async function listCurrentInputsForTopic(
  db: D1Database,
  userId: string,
  topicId: string,
): Promise<DailyInput[]> {
  const { results } = await db
    .prepare(
      `SELECT id, user_id, topic_id, title, body, status, read_at, saved_at, archived_at, created_at
       FROM daily_inputs
       WHERE user_id = ? AND topic_id = ?
         AND ${dailyInputTopicDetailSetSql}
       ORDER BY created_at ASC, id ASC`,
    )
    .bind(userId, topicId)
    .all<DailyInputRow>();
  return (results ?? []).map((row) => toDailyInput(row));
}

export async function getOwnedDailyInput(
  db: D1Database,
  userId: string,
  inputId: string,
): Promise<DailyInputRow | null> {
  const row = await db
    .prepare(
      `SELECT id, user_id, topic_id, title, body, status, read_at, saved_at, archived_at, created_at
       FROM daily_inputs
       WHERE id = ?`,
    )
    .bind(inputId)
    .first<DailyInputRow>();
  if (!row || row.user_id !== userId) {
    return null;
  }
  return row;
}

export async function markDailyInputRead(
  db: D1Database,
  inputId: string,
  now: Date = new Date(),
): Promise<DailyInput | null> {
  const readAt = now.toISOString();
  const result = await db
    .prepare(
      `UPDATE daily_inputs
       SET status = 'read', read_at = ?
       WHERE id = ? AND status = 'unread'`,
    )
    .bind(readAt, inputId)
    .run();
  if ((result.meta.changes ?? 0) === 0) {
    return null;
  }
  const row = await db
    .prepare(
      `SELECT id, user_id, topic_id, title, body, status, read_at, saved_at, archived_at, created_at
       FROM daily_inputs WHERE id = ?`,
    )
    .bind(inputId)
    .first<DailyInputRow>();
  return row ? toDailyInput(row) : null;
}

export async function saveDailyInput(
  db: D1Database,
  inputId: string,
  now: Date = new Date(),
): Promise<DailyInput | null> {
  const savedAt = now.toISOString();
  const result = await db
    .prepare(
      `UPDATE daily_inputs
       SET status = 'saved',
           saved_at = ?,
           read_at = COALESCE(read_at, ?),
           archived_at = NULL,
           topic_detail_visible = CASE WHEN status = 'archived' THEN 0 ELSE 1 END
       WHERE id = ? AND status IN ('unread', 'read', 'archived')`,
    )
    .bind(savedAt, savedAt, inputId)
    .run();
  if ((result.meta.changes ?? 0) === 0) {
    return null;
  }
  const row = await db
    .prepare(
      `SELECT id, user_id, topic_id, title, body, status, read_at, saved_at, archived_at, created_at
       FROM daily_inputs WHERE id = ?`,
    )
    .bind(inputId)
    .first<DailyInputRow>();
  return row ? toDailyInput(row) : null;
}

export async function unsaveDailyInput(
  db: D1Database,
  inputId: string,
  now: Date = new Date(),
): Promise<DailyInput | null> {
  const existing = await db
    .prepare(
      `SELECT topic_detail_visible
       FROM daily_inputs
       WHERE id = ? AND status = 'saved'`,
    )
    .bind(inputId)
    .first<{ topic_detail_visible: number }>();
  if (!existing) {
    return null;
  }

  const result =
    existing.topic_detail_visible === 1
      ? await db
          .prepare(
            `UPDATE daily_inputs
             SET status = 'read',
                 saved_at = NULL,
                 archived_at = NULL,
                 topic_detail_visible = 1,
                 read_at = COALESCE(read_at, ?)
             WHERE id = ? AND status = 'saved'`,
          )
          .bind(now.toISOString(), inputId)
          .run()
      : await db
          .prepare(
            `UPDATE daily_inputs
             SET status = 'archived',
                 saved_at = NULL,
                 archived_at = ?,
                 topic_detail_visible = 0
             WHERE id = ? AND status = 'saved'`,
          )
          .bind(now.toISOString(), inputId)
          .run();
  if ((result.meta.changes ?? 0) === 0) {
    return null;
  }
  const row = await db
    .prepare(
      `SELECT id, user_id, topic_id, title, body, status, read_at, saved_at, archived_at, created_at
       FROM daily_inputs WHERE id = ?`,
    )
    .bind(inputId)
    .first<DailyInputRow>();
  return row ? toDailyInput(row) : null;
}

export async function hideAllSavedFromTopicDetail(
  db: D1Database,
  topicId: string,
): Promise<void> {
  await db
    .prepare(
      `UPDATE daily_inputs
       SET topic_detail_visible = 0
       WHERE topic_id = ?
         AND status = 'saved'
         AND topic_detail_visible = 1`,
    )
    .bind(topicId)
    .run();
}

export async function archiveReadInputsForTopic(
  db: D1Database,
  topicId: string,
  now: Date = new Date(),
): Promise<void> {
  const archivedAt = now.toISOString();
  await db
    .prepare(
      `UPDATE daily_inputs
       SET status = 'archived',
           archived_at = ?,
           topic_detail_visible = 0
       WHERE topic_id = ? AND status = 'read'`,
    )
    .bind(archivedAt, topicId)
    .run();
}

export async function listTopicInputsForDuplicateCheck(
  db: D1Database,
  topicId: string,
): Promise<Array<{ title: string; body: string }>> {
  const { results } = await db
    .prepare(
      `SELECT title, body
       FROM daily_inputs
       WHERE topic_id = ?
       ORDER BY created_at DESC, id DESC`,
    )
    .bind(topicId)
    .all<{ title: string; body: string }>();
  return results ?? [];
}

export async function insertGeneratedInputs(
  db: D1Database,
  input: {
    userId: string;
    topicId: string;
    items: Array<{ title: string; body: string }>;
    createdAt?: string;
  },
): Promise<void> {
  if (input.items.length === 0) {
    return;
  }
  const createdAt = input.createdAt ?? new Date().toISOString();
  await db.batch(
    input.items.map((item) =>
      db
        .prepare(
          `INSERT INTO daily_inputs
            (id, user_id, topic_id, title, body, status, read_at, saved_at, archived_at, topic_detail_visible, created_at)
           VALUES (?, ?, ?, ?, ?, 'unread', NULL, NULL, NULL, 1, ?)`,
        )
        .bind(
          crypto.randomUUID(),
          input.userId,
          input.topicId,
          item.title,
          item.body,
          createdAt,
        ),
    ),
  );
}

export async function insertDailyInputGenerationLock(
  db: D1Database,
  topicId: string,
  jstDate: string,
): Promise<void> {
  await db
    .prepare(
      `INSERT OR IGNORE INTO daily_input_generation_locks (topic_id, jst_date, created_at)
       VALUES (?, ?, ?)`,
    )
    .bind(topicId, jstDate, new Date().toISOString())
    .run();
}

export async function hasDailyInputGenerationLock(
  db: D1Database,
  topicId: string,
  jstDate: string,
): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT topic_id
       FROM daily_input_generation_locks
       WHERE topic_id = ? AND jst_date = ?`,
    )
    .bind(topicId, jstDate)
    .first<{ topic_id: string }>();
  return Boolean(row);
}

export async function purgeExpiredArchivedInputs(
  db: D1Database,
  now: Date = new Date(),
): Promise<void> {
  await db
    .prepare(
      `DELETE FROM daily_inputs
       WHERE status = 'archived'
         AND archived_at IS NOT NULL
         AND archived_at < ?`,
    )
    .bind(archiveCutoffIso(now))
    .run();
}

export async function listTopicsNeedingGeneration(
  db: D1Database,
  jstDate: string,
): Promise<Array<{ topicId: string; userId: string }>> {
  const { results } = await db
    .prepare(
      `SELECT p.id AS topic_id, p.user_id AS user_id
       FROM daily_input_topics p
       WHERE p.enabled = 1
         AND p.generation_in_progress = 0
         AND NOT EXISTS (
           SELECT 1 FROM daily_input_generation_locks l
           WHERE l.topic_id = p.id AND l.jst_date = ?
         )`,
    )
    .bind(jstDate)
    .all<{ topic_id: string; user_id: string }>();

  return (results ?? []).map((row) => ({
    topicId: row.topic_id,
    userId: row.user_id,
  }));
}