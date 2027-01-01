/**
 * デイリーインプットの D1 アクセス。
 * トピック / 生成物 / 日次ロックの読み書きをまとめる。
 */
import type {
  DailyInput,
  DailyInputStatus,
  DailyInputTopic,
} from "@shared/schemas";
import { formatJstDate } from "@shared/daily-input";

export const DAILY_INPUT_ENABLED_TOPIC_LIMIT = 3;
export const DAILY_INPUT_CURRENT_SET_TARGET = 3;
export const DAILY_INPUT_ARCHIVE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
export const DAILY_INPUT_RECENT_TITLE_LIMIT = 20;

export interface DailyInputTopicRow {
  id: string;
  user_id: string;
  title: string;
  content: string;
  enabled: number;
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
  lockedToday: boolean;
}

function toDailyInputStatus(value: string): DailyInputStatus {
  if (value === "unread" || value === "read" || value === "saved") {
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
         AND status IN ('unread', 'read')
         AND (status = 'unread' OR archived_at IS NULL)`,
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
      `SELECT id, user_id, title, content, enabled, created_at, updated_at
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

export async function getTopicGenerationState(
  db: D1Database,
  topicId: string,
  jstDate: string,
): Promise<TopicGenerationState> {
  const currentCount = await countCurrentSetForTopic(db, topicId);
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
    lockedToday: Boolean(lock),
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
    canRetry:
      enabled &&
      !state.lockedToday &&
      state.currentCount < DAILY_INPUT_CURRENT_SET_TARGET,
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
      `SELECT id, user_id, title, content, enabled, created_at, updated_at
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

export async function listDailyInputTopicsForSaved(
  db: D1Database,
  userId: string,
  jstDate: string,
): Promise<DailyInputTopic[]> {
  const { results } = await db
    .prepare(
      `SELECT DISTINCT t.id, t.user_id, t.title, t.content, t.enabled, t.created_at, t.updated_at
       FROM daily_input_topics t
       INNER JOIN daily_inputs i ON i.topic_id = t.id
       WHERE t.user_id = ? AND i.user_id = ? AND i.status = 'saved'
       ORDER BY t.created_at ASC, t.id ASC`,
    )
    .bind(userId, userId)
    .all<DailyInputTopicRow>();

  const topics: DailyInputTopic[] = [];
  for (const row of results ?? []) {
    const state = await getTopicGenerationState(db, row.id, jstDate);
    topics.push(toDailyInputTopic(row, state));
  }
  return topics;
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
        (id, user_id, title, content, enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, ?, ?)`,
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
  const cutoff = archiveCutoffIso(now);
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
           AND status != 'saved'
           AND (
             status = 'unread'
             OR (
               status = 'read'
               AND (
                 archived_at IS NULL
                 OR archived_at >= ?
               )
             )
           )`,
      )
      .bind(topicId, userId, cutoff),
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

  if (status === "read") {
    sql += ` AND i.status = 'read' AND i.archived_at IS NOT NULL`;
  } else {
    sql += ` AND i.status = ?`;
    binds.push(status);
  }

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
         AND (
           status = 'unread'
           OR (status = 'read' AND archived_at IS NULL)
         )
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
           read_at = COALESCE(read_at, ?)
       WHERE id = ? AND status IN ('unread', 'read')`,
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
  const archivedAt = now.toISOString();
  const result = await db
    .prepare(
      `UPDATE daily_inputs
       SET status = 'read',
           saved_at = NULL,
           read_at = ?,
           archived_at = ?
       WHERE id = ? AND status = 'saved'`,
    )
    .bind(archivedAt, archivedAt, inputId)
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

export async function archiveUnarchivedReadForTopic(
  db: D1Database,
  topicId: string,
  now: Date = new Date(),
): Promise<void> {
  const archivedAt = now.toISOString();
  await db
    .prepare(
      `UPDATE daily_inputs
       SET archived_at = ?
       WHERE topic_id = ? AND status = 'read' AND archived_at IS NULL`,
    )
    .bind(archivedAt, topicId)
    .run();
}

export async function maxGenerationLockJstDateForTopic(
  db: D1Database,
  topicId: string,
): Promise<string | null> {
  const row = await db
    .prepare(
      `SELECT MAX(jst_date) AS jst_date
       FROM daily_input_generation_locks
       WHERE topic_id = ?`,
    )
    .bind(topicId)
    .first<{ jst_date: string | null }>();
  return row?.jst_date ?? null;
}

export async function minCurrentSetJstDateForTopic(
  db: D1Database,
  topicId: string,
): Promise<string | null> {
  const row = await db
    .prepare(
      `SELECT MIN(created_at) AS created_at
       FROM daily_inputs
       WHERE topic_id = ?
         AND (
           status = 'unread'
           OR (status = 'read' AND archived_at IS NULL)
         )`,
    )
    .bind(topicId)
    .first<{ created_at: string | null }>();
  if (!row?.created_at) {
    return null;
  }
  return formatJstDate(new Date(row.created_at));
}

export async function hasCurrentSetItemsOnJstDate(
  db: D1Database,
  topicId: string,
  jstDate: string,
): Promise<boolean> {
  const { results } = await db
    .prepare(
      `SELECT created_at
       FROM daily_inputs
       WHERE topic_id = ?
         AND (
           status = 'unread'
           OR (status = 'read' AND archived_at IS NULL)
         )`,
    )
    .bind(topicId)
    .all<{ created_at: string }>();

  for (const row of results ?? []) {
    if (formatJstDate(new Date(row.created_at)) === jstDate) {
      return true;
    }
  }
  return false;
}

export async function isNewJstProcessingDayForTopic(
  db: D1Database,
  topicId: string,
  jstDate: string,
): Promise<boolean> {
  if (await hasCurrentSetItemsOnJstDate(db, topicId, jstDate)) {
    return false;
  }
  const maxLock = await maxGenerationLockJstDateForTopic(db, topicId);
  const minSet = await minCurrentSetJstDateForTopic(db, topicId);
  const anchor = maxLock ?? minSet;
  if (anchor === null) {
    return true;
  }
  return jstDate > anchor;
}

export async function deleteUnreadForTopic(
  db: D1Database,
  topicId: string,
): Promise<void> {
  await db
    .prepare(`DELETE FROM daily_inputs WHERE topic_id = ? AND status = 'unread'`)
    .bind(topicId)
    .run();
}

export async function hasUnarchivedReadForTopic(
  db: D1Database,
  topicId: string,
): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT id FROM daily_inputs
       WHERE topic_id = ? AND status = 'read' AND archived_at IS NULL
       LIMIT 1`,
    )
    .bind(topicId)
    .first<{ id: string }>();
  return Boolean(row);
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
            (id, user_id, topic_id, title, body, status, read_at, saved_at, archived_at, created_at)
           VALUES (?, ?, ?, ?, ?, 'unread', NULL, NULL, NULL, ?)`,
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
       WHERE status = 'read'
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
         AND NOT EXISTS (
           SELECT 1 FROM daily_input_generation_locks l
           WHERE l.topic_id = p.id AND l.jst_date = ?
         )
         AND (
           EXISTS (
             SELECT 1 FROM daily_inputs i
             WHERE i.topic_id = p.id
               AND i.status = 'read'
               AND i.archived_at IS NULL
           )
           OR (
             SELECT COUNT(*) FROM daily_inputs i
             WHERE i.topic_id = p.id
               AND (
                 i.status = 'unread'
                 OR (i.status = 'read' AND i.archived_at IS NULL)
               )
           ) < ?
         )`,
    )
    .bind(jstDate, DAILY_INPUT_CURRENT_SET_TARGET)
    .all<{ topic_id: string; user_id: string }>();

  return (results ?? []).map((row) => ({
    topicId: row.topic_id,
    userId: row.user_id,
  }));
}