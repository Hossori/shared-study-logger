/**
 * D1(`DB`バインディング)へのクエリヘルパー。
 * ユーザー/グループ取得、管理者向けユーザー・グループ・所属の作成、
 * 記録一覧のカーソルページネーション、記録の作成/更新/削除、
 * 記録リアクション、push_subscriptions / app_notifications CRUDをまとめる。
 */
import type {
  AvatarKey,
  Group,
  GroupMember,
  InAppNotification,
  PublicUser,
  ReactionStamp,
  ReactionSummary,
  RecordReactionEntry,
  StudyRecord,
  TimeInputMode,
  User,
  UserRole,
} from "@shared/schemas";
import { REACTION_STAMPS } from "@shared/schemas";

export interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  password_salt: string;
  password_iterations: number;
  display_name: string;
  role: string | null;
  bio: string | null;
  avatar_key: string | null;
  time_input_mode: string;
  session_version: number;
  created_at: string;
}

export interface GroupRow {
  id: string;
  name: string;
  created_at: string;
}

export interface StudyRecordRow {
  id: string;
  group_id: string;
  user_id: string;
  author_display_name: string;
  author_avatar_key: string | null;
  study_datetime: string;
  title: string;
  duration_minutes: number | null;
  memo: string | null;
  created_at: string;
  updated_at: string;
}

/** 一覧ソート・カーソル用。SELECT / WHERE / ORDER BY で同一式を使う。 */
const STUDY_RECORD_END_DATETIME_SQL =
  "datetime(sr.study_datetime, '+' || COALESCE(sr.duration_minutes, 0) || ' minutes')";

interface StudyRecordListRow extends StudyRecordRow {
  _sort_end_datetime: string;
}

export interface PushSubscriptionRow {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth_key: string;
  user_agent: string | null;
  created_at: string;
}

// ---- users ------------------------------------------------------------

export async function getUserByEmail(
  db: D1Database,
  email: string,
): Promise<UserRow | null> {
  const row = await db
    .prepare("SELECT * FROM users WHERE email = ?")
    .bind(email)
    .first<UserRow>();
  return row ?? null;
}

export async function getUserById(
  db: D1Database,
  id: string,
): Promise<UserRow | null> {
  const row = await db
    .prepare("SELECT * FROM users WHERE id = ?")
    .bind(id)
    .first<UserRow>();
  return row ?? null;
}

interface UserDisplayRow {
  display_name: string;
  avatar_key: string | null;
}

async function getUserDisplayById(
  db: D1Database,
  id: string,
): Promise<UserDisplayRow | null> {
  const row = await db
    .prepare("SELECT display_name, avatar_key FROM users WHERE id = ?")
    .bind(id)
    .first<UserDisplayRow>();
  return row ?? null;
}

/** DB の time_input_mode を API の TimeInputMode にする。未知値は default。 */
export function timeInputModeFromColumn(value: string): TimeInputMode {
  return value === "analog_clock" ? "analogClock" : "default";
}

/** API の TimeInputMode を DB 列の値にする。 */
export function timeInputModeToColumn(
  mode: TimeInputMode,
): "default" | "analog_clock" {
  return mode === "analogClock" ? "analog_clock" : "default";
}

/** UserRow を API レスポンスの形に移す。値の合否は応答の jsonParsed が判定する。 */
export function toUser(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role as UserRole,
    bio: row.bio ?? null,
    avatarKey: row.avatar_key as AvatarKey | null,
    timeInputMode: timeInputModeFromColumn(row.time_input_mode),
    createdAt: row.created_at,
  };
}

/** 公開プロフィール（email を含めない）。 */
export function toPublicUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    displayName: row.display_name,
    bio: row.bio ?? null,
    avatarKey: row.avatar_key as AvatarKey | null,
    createdAt: row.created_at,
  };
}

export interface UpdateUserProfileInput {
  displayName?: string;
  bio?: string | null;
  avatarKey?: AvatarKey | null;
}

export async function updateUserProfile(
  db: D1Database,
  userId: string,
  input: UpdateUserProfileInput,
): Promise<UserRow | null> {
  const sets: string[] = [];
  const values: unknown[] = [];

  if (input.displayName !== undefined) {
    sets.push("display_name = ?");
    values.push(input.displayName);
  }
  if (input.bio !== undefined) {
    sets.push("bio = ?");
    values.push(input.bio);
  }
  if (input.avatarKey !== undefined) {
    sets.push("avatar_key = ?");
    values.push(input.avatarKey);
  }

  if (sets.length === 0) {
    return getUserById(db, userId);
  }

  values.push(userId);
  await db
    .prepare(`UPDATE users SET ${sets.join(", ")} WHERE id = ?`)
    .bind(...values)
    .run();

  return getUserById(db, userId);
}

export async function updateUserTimeInputMode(
  db: D1Database,
  userId: string,
  mode: TimeInputMode,
): Promise<UserRow | null> {
  await db
    .prepare("UPDATE users SET time_input_mode = ? WHERE id = ?")
    .bind(timeInputModeToColumn(mode), userId)
    .run();
  return getUserById(db, userId);
}

export async function updateUserPassword(
  db: D1Database,
  userId: string,
  passwordHash: string,
  passwordSalt: string,
  passwordIterations: number,
): Promise<void> {
  await db
    .prepare(
      "UPDATE users SET password_hash = ?, password_salt = ?, password_iterations = ? WHERE id = ?",
    )
    .bind(passwordHash, passwordSalt, passwordIterations, userId)
    .run();
}

/** パスワード変更後に既存セッションを無効化するため session_version を進める。 */
export async function bumpUserSessionVersion(
  db: D1Database,
  userId: string,
): Promise<number | null> {
  await db
    .prepare(
      "UPDATE users SET session_version = session_version + 1 WHERE id = ?",
    )
    .bind(userId)
    .run();
  const row = await getUserById(db, userId);
  return row?.session_version ?? null;
}

/** 全ユーザーを作成順で返す（管理用。password は UserRow に含まれるが API では toUser する）。 */
export async function listUsers(db: D1Database): Promise<UserRow[]> {
  const { results } = await db
    .prepare(
      "SELECT * FROM users ORDER BY created_at ASC, id ASC",
    )
    .all<UserRow>();
  return results ?? [];
}

export interface CreateUserInput {
  id: string;
  email: string;
  passwordHash: string;
  passwordSalt: string;
  passwordIterations: number;
  displayName: string;
}

/** ユーザーを作成する。role は USER 固定、bio / avatar_key は NULL。 */
export async function createUser(
  db: D1Database,
  input: CreateUserInput,
): Promise<UserRow> {
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO users
        (id, email, password_hash, password_salt, password_iterations, display_name, bio, avatar_key, role, created_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, 'USER', ?)`,
    )
    .bind(
      input.id,
      input.email,
      input.passwordHash,
      input.passwordSalt,
      input.passwordIterations,
      input.displayName,
      now,
    )
    .run();

  const row = await getUserById(db, input.id);
  if (!row) {
    throw new Error("failed_to_create_user");
  }
  return row;
}

// ---- groups -------------------------------------------------------------

export async function getGroupsForUser(
  db: D1Database,
  userId: string,
): Promise<GroupRow[]> {
  const { results } = await db
    .prepare(
      `SELECT g.* FROM groups g
       INNER JOIN group_members gm ON gm.group_id = g.id
       WHERE gm.user_id = ?
       ORDER BY g.created_at ASC, g.id ASC`,
    )
    .bind(userId)
    .all<GroupRow>();
  return results ?? [];
}

export async function isUserInGroup(
  db: D1Database,
  userId: string,
  groupId: string,
): Promise<boolean> {
  const row = await db
    .prepare(
      "SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?",
    )
    .bind(groupId, userId)
    .first();
  return row !== null;
}

/** グループ所属メンバーの公開情報を返す（email / bio は含めない）。 */
export async function listGroupMembers(
  db: D1Database,
  groupId: string,
): Promise<GroupMember[]> {
  const { results } = await db
    .prepare(
      `SELECT u.id, u.display_name, u.avatar_key
       FROM group_members gm
       INNER JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = ?
       ORDER BY gm.joined_at ASC, u.id ASC`,
    )
    .bind(groupId)
    .all<{ id: string; display_name: string; avatar_key: string | null }>();

  return (results ?? []).map((row) => ({
    id: row.id,
    displayName: row.display_name,
    avatarKey: row.avatar_key as AvatarKey | null,
  }));
}

/** 指定グループに所属する他メンバーのuserIdを返す(Push通知の送信対象)。 */
export async function getOtherGroupMemberUserIds(
  db: D1Database,
  groupId: string,
  excludeUserId: string,
): Promise<string[]> {
  const { results } = await db
    .prepare(
      "SELECT user_id FROM group_members WHERE group_id = ? AND user_id != ?",
    )
    .bind(groupId, excludeUserId)
    .all<{ user_id: string }>();
  return (results ?? []).map((r) => r.user_id);
}

export function toGroup(row: GroupRow): Group {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
  };
}

export async function getGroupById(
  db: D1Database,
  id: string,
): Promise<GroupRow | null> {
  const row = await db
    .prepare("SELECT * FROM groups WHERE id = ?")
    .bind(id)
    .first<GroupRow>();
  return row ?? null;
}

export async function listAllGroups(db: D1Database): Promise<GroupRow[]> {
  const { results } = await db
    .prepare("SELECT * FROM groups ORDER BY created_at ASC, id ASC")
    .all<GroupRow>();
  return results ?? [];
}

export interface GroupWithMembers {
  group: GroupRow;
  members: UserRow[];
}

interface GroupMemberJoinRow extends UserRow {
  group_id: string;
}

/** 全グループをメンバー付きで返す（管理用。所属不問）。 */
export async function listAllGroupsWithMembers(
  db: D1Database,
): Promise<GroupWithMembers[]> {
  const groups = await listAllGroups(db);
  const { results } = await db
    .prepare(
      `SELECT gm.group_id,
              u.id, u.email, u.password_hash, u.password_salt, u.display_name,
              u.role, u.bio, u.avatar_key, u.time_input_mode, u.password_iterations, u.session_version, u.created_at
       FROM group_members gm
       INNER JOIN users u ON u.id = gm.user_id
       ORDER BY gm.joined_at ASC, u.id ASC`,
    )
    .all<GroupMemberJoinRow>();

  const membersByGroup = new Map<string, UserRow[]>();
  for (const row of results ?? []) {
    const { group_id: groupId, ...user } = row;
    const members = membersByGroup.get(groupId);
    if (members) {
      members.push(user);
    } else {
      membersByGroup.set(groupId, [user]);
    }
  }

  return groups.map((group) => ({
    group,
    members: membersByGroup.get(group.id) ?? [],
  }));
}

export interface CreateGroupInput {
  id: string;
  name: string;
}

export async function createGroup(
  db: D1Database,
  input: CreateGroupInput,
): Promise<GroupRow> {
  const now = new Date().toISOString();
  await db
    .prepare("INSERT INTO groups (id, name, created_at) VALUES (?, ?, ?)")
    .bind(input.id, input.name, now)
    .run();
  return { id: input.id, name: input.name, created_at: now };
}

export async function addGroupMember(
  db: D1Database,
  groupId: string,
  userId: string,
): Promise<void> {
  const now = new Date().toISOString();
  await db
    .prepare(
      "INSERT INTO group_members (group_id, user_id, joined_at) VALUES (?, ?, ?)",
    )
    .bind(groupId, userId, now)
    .run();
}

/** 所属を削除する。削除できたら true。 */
export async function removeGroupMember(
  db: D1Database,
  groupId: string,
  userId: string,
): Promise<boolean> {
  const result = await db
    .prepare(
      "DELETE FROM group_members WHERE group_id = ? AND user_id = ?",
    )
    .bind(groupId, userId)
    .run();
  return (result.meta.changes ?? 0) > 0;
}

// ---- study_records --------------------------------------------------------

export interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
}

function encodeCursor(sortKey: string, id: string): string {
  const bytes = new TextEncoder().encode(`${sortKey}|${id}`);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

const STUDY_RECORD_CURSOR_SORT_KEY_PATTERN =
  /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

function decodeCursor(
  cursor: string,
): { sortKey: string; id: string } | null {
  try {
    const binary = atob(cursor);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const decoded = new TextDecoder().decode(bytes);
    const parts = decoded.split("|");
    if (parts.length !== 2) return null;
    const [sortKey, id] = parts;
    if (!sortKey || !id) return null;
    if (!STUDY_RECORD_CURSOR_SORT_KEY_PATTERN.test(sortKey)) return null;
    return { sortKey, id };
  } catch {
    return null;
  }
}

/** カーソル文字列をパースする。不正な場合は null を返す。 */
export function parseStudyRecordsCursor(
  cursor: string,
): { sortKey: string; id: string } | null {
  return decodeCursor(cursor);
}

function studyRecordSortKey(row: StudyRecordListRow): string {
  return row._sort_end_datetime;
}

function toStudyRecord(
  row: StudyRecordRow,
  reactions: ReactionSummary[] = [],
): StudyRecord {
  return {
    id: row.id,
    groupId: row.group_id,
    userId: row.user_id,
    authorDisplayName: row.author_display_name,
    authorAvatarKey: row.author_avatar_key as AvatarKey | null,
    studyDatetime: row.study_datetime,
    title: row.title,
    durationMinutes: row.duration_minutes ?? null,
    memo: row.memo,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    reactions,
  };
}

const STAMP_ORDER = new Map(
  REACTION_STAMPS.map((stamp, index) => [stamp, index]),
);

function sortReactionSummaries(
  summaries: ReactionSummary[],
): ReactionSummary[] {
  return [...summaries].sort(
    (a, b) =>
      (STAMP_ORDER.get(a.stamp) ?? 99) - (STAMP_ORDER.get(b.stamp) ?? 99),
  );
}

interface ReactionAggregateRow {
  record_id: string;
  stamp: string;
  count: number;
  reacted_by_me: number;
}

/** ページ内の記録IDを IN してスタンプ集計する（N+1禁止）。 */
async function listReactionSummariesByRecordIds(
  db: D1Database,
  recordIds: string[],
  currentUserId: string,
): Promise<Map<string, ReactionSummary[]>> {
  const byRecord = new Map<string, ReactionSummary[]>();
  for (const id of recordIds) {
    byRecord.set(id, []);
  }
  if (recordIds.length === 0) {
    return byRecord;
  }

  const REACTION_SUMMARY_RECORD_ID_CHUNK = 99;

  const fetchChunk = async (ids: string[]): Promise<ReactionAggregateRow[]> => {
    if (ids.length === 0) return [];
    const placeholders = ids.map(() => "?").join(", ");
    const { results } = await db
      .prepare(
        `SELECT record_id, stamp,
                COUNT(*) AS count,
                SUM(user_id = ?) AS reacted_by_me
         FROM record_reactions
         WHERE record_id IN (${placeholders})
         GROUP BY record_id, stamp`,
      )
      .bind(currentUserId, ...ids)
      .all<ReactionAggregateRow>();
    return results ?? [];
  };

  const chunks: string[][] = [];
  for (let i = 0; i < recordIds.length; i += REACTION_SUMMARY_RECORD_ID_CHUNK) {
    chunks.push(recordIds.slice(i, i + REACTION_SUMMARY_RECORD_ID_CHUNK));
  }
  const chunkResults = await Promise.all(chunks.map((ids) => fetchChunk(ids)));

  for (const rows of chunkResults) {
    for (const row of rows) {
      const list = byRecord.get(row.record_id);
      if (!list) continue;
      list.push({
        stamp: row.stamp as ReactionStamp,
        count: Number(row.count),
        reactedByMe: Number(row.reacted_by_me) > 0,
      });
    }
  }

  for (const [id, list] of byRecord) {
    byRecord.set(id, sortReactionSummaries(list));
  }
  return byRecord;
}

/** グループ内の学習記録を新しい順にカーソルページネーションで取得する。 */
export async function listStudyRecords(
  db: D1Database,
  groupId: string,
  currentUserId: string,
  options: { cursor?: string; limit: number; userIds?: string[] },
): Promise<CursorPage<StudyRecord>> {
  const { limit } = options;
  const cursorParts = options.cursor ? decodeCursor(options.cursor) : null;
  if (options.cursor && !cursorParts) {
    throw new Error("invalid_cursor");
  }

  const userIds = options.userIds?.length ? options.userIds : undefined;

  const where = ["sr.group_id = ?"];
  const binds: unknown[] = [groupId];

  if (userIds) {
    where.push(`sr.user_id IN (${userIds.map(() => "?").join(", ")})`);
    binds.push(...userIds);
  }

  if (cursorParts) {
    where.push(`(
      ${STUDY_RECORD_END_DATETIME_SQL} < ?
      OR (
        ${STUDY_RECORD_END_DATETIME_SQL} = ?
        AND sr.id < ?
      )
    )`);
    binds.push(cursorParts.sortKey, cursorParts.sortKey, cursorParts.id);
  }

  const sql = `
    SELECT sr.id, sr.group_id, sr.user_id, u.display_name AS author_display_name,
           u.avatar_key AS author_avatar_key,
           sr.study_datetime, sr.title, sr.duration_minutes, sr.memo,
           sr.created_at, sr.updated_at,
           ${STUDY_RECORD_END_DATETIME_SQL} AS _sort_end_datetime
    FROM study_records sr
    INNER JOIN users u ON u.id = sr.user_id
    WHERE ${where.join(" AND ")}
    ORDER BY ${STUDY_RECORD_END_DATETIME_SQL} DESC, sr.id DESC
    LIMIT ?
  `;
  binds.push(limit + 1);

  const { results } = await db
    .prepare(sql)
    .bind(...binds)
    .all<StudyRecordListRow>();
  const rows = results ?? [];

  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const lastRow = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && lastRow
      ? encodeCursor(studyRecordSortKey(lastRow), lastRow.id)
      : null;

  const reactionsByRecord = await listReactionSummariesByRecordIds(
    db,
    pageRows.map((row) => row.id),
    currentUserId,
  );

  return {
    items: pageRows.map((row) =>
      toStudyRecord(row, reactionsByRecord.get(row.id) ?? []),
    ),
    nextCursor,
  };
}

export interface CreateStudyRecordInput {
  id: string;
  groupId: string;
  userId: string;
  studyDatetime: string | null;
  title: string;
  durationMinutes?: number | null;
  memo?: string | null;
}

export async function createStudyRecord(
  db: D1Database,
  input: CreateStudyRecordInput,
): Promise<StudyRecord> {
  const now = new Date().toISOString();
  const studyDatetime = input.studyDatetime ?? now;
  await db
    .prepare(
      `INSERT INTO study_records
        (id, group_id, user_id, study_datetime, title, duration_minutes, memo, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      input.id,
      input.groupId,
      input.userId,
      studyDatetime,
      input.title,
      input.durationMinutes ?? null,
      input.memo ?? null,
      now,
      now,
    )
    .run();

  const author = await getUserDisplayById(db, input.userId);

  return {
    id: input.id,
    groupId: input.groupId,
    userId: input.userId,
    authorDisplayName: author?.display_name,
    authorAvatarKey: (author?.avatar_key ?? null) as AvatarKey | null,
    studyDatetime,
    title: input.title,
    durationMinutes: input.durationMinutes ?? null,
    memo: input.memo ?? null,
    createdAt: now,
    updatedAt: now,
    reactions: [],
  };
}

/** グループ内の学習記録を1件取得する。存在しなければ null。 */
export async function getStudyRecord(
  db: D1Database,
  groupId: string,
  recordId: string,
  currentUserId: string,
): Promise<StudyRecord | null> {
  const row = await db
    .prepare(
      `SELECT sr.id, sr.group_id, sr.user_id, u.display_name AS author_display_name,
              u.avatar_key AS author_avatar_key,
              sr.study_datetime, sr.title, sr.duration_minutes, sr.memo,
              sr.created_at, sr.updated_at
       FROM study_records sr
       INNER JOIN users u ON u.id = sr.user_id
       WHERE sr.group_id = ? AND sr.id = ?`,
    )
    .bind(groupId, recordId)
    .first<StudyRecordRow>();
  if (!row) return null;
  const reactionsByRecord = await listReactionSummariesByRecordIds(
    db,
    [row.id],
    currentUserId,
  );
  return toStudyRecord(row, reactionsByRecord.get(row.id) ?? []);
}

export interface UpdateStudyRecordInput {
  studyDatetime: string | null;
  title: string;
  durationMinutes?: number | null;
  memo?: string | null;
}

/** 学習記録を更新する。updated_at を現在時刻に更新する。 */
export async function updateStudyRecord(
  db: D1Database,
  groupId: string,
  recordId: string,
  currentUserId: string,
  input: UpdateStudyRecordInput,
): Promise<StudyRecord | null> {
  const existing = await getStudyRecord(db, groupId, recordId, currentUserId);
  if (!existing) return null;

  const now = new Date().toISOString();
  const durationMinutes =
    input.durationMinutes === undefined
      ? (existing.durationMinutes ?? null)
      : input.durationMinutes;
  const studyDatetime =
    input.studyDatetime ?? existing.createdAt;
  const result = await db
    .prepare(
      `UPDATE study_records
       SET study_datetime = ?, title = ?, duration_minutes = ?, memo = ?, updated_at = ?
       WHERE group_id = ? AND id = ? AND user_id = ?`,
    )
    .bind(
      studyDatetime,
      input.title,
      durationMinutes,
      input.memo ?? null,
      now,
      groupId,
      recordId,
      currentUserId,
    )
    .run();

  // 取得〜更新の間に削除された場合など、実際に更新されなければ null
  if ((result.meta.changes ?? 0) === 0) return null;

  return {
    ...existing,
    studyDatetime,
    title: input.title,
    durationMinutes,
    memo: input.memo ?? null,
    updatedAt: now,
  };
}

/** 学習記録を削除する。削除できたら true。 */
export async function deleteStudyRecord(
  db: D1Database,
  groupId: string,
  recordId: string,
  userId: string,
): Promise<boolean> {
  const result = await db
    .prepare(
      "DELETE FROM study_records WHERE group_id = ? AND id = ? AND user_id = ?",
    )
    .bind(groupId, recordId, userId)
    .run();
  return (result.meta.changes ?? 0) > 0;
}

export interface AddRecordReactionInput {
  id: string;
  recordId: string;
  userId: string;
  stamp: ReactionStamp;
}

/** 記録にスタンプを付ける。同一ユーザー×同一スタンプが既にあれば null。 */
export async function addRecordReaction(
  db: D1Database,
  input: AddRecordReactionInput,
): Promise<RecordReactionEntry | null> {
  const now = new Date().toISOString();
  const result = await db
    .prepare(
      `INSERT INTO record_reactions (id, record_id, user_id, stamp, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(record_id, user_id, stamp) DO NOTHING`,
    )
    .bind(input.id, input.recordId, input.userId, input.stamp, now)
    .run();
  if ((result.meta.changes ?? 0) === 0) return null;

  const user = await getUserDisplayById(db, input.userId);
  return {
    stamp: input.stamp,
    userId: input.userId,
    displayName: user?.display_name ?? "",
  };
}

/** 自分のスタンプ行だけ削除する。削除できたら true。 */
export async function deleteRecordReaction(
  db: D1Database,
  recordId: string,
  userId: string,
  stamp: ReactionStamp,
): Promise<boolean> {
  const result = await db
    .prepare(
      `DELETE FROM record_reactions
       WHERE record_id = ? AND user_id = ? AND stamp = ?`,
    )
    .bind(recordId, userId, stamp)
    .run();
  return (result.meta.changes ?? 0) > 0;
}

/** 記録のリアクション一覧（created_at, id 昇順）。 */
export async function listRecordReactions(
  db: D1Database,
  recordId: string,
): Promise<RecordReactionEntry[]> {
  const { results } = await db
    .prepare(
      `SELECT rr.stamp AS stamp, rr.user_id AS user_id,
              u.display_name AS display_name
       FROM record_reactions rr
       INNER JOIN users u ON u.id = rr.user_id
       WHERE rr.record_id = ?
       ORDER BY rr.created_at ASC, rr.id ASC`,
    )
    .bind(recordId)
    .all<{ stamp: string; user_id: string; display_name: string }>();

  return (results ?? []).map((row) => ({
    stamp: row.stamp as ReactionStamp,
    userId: row.user_id,
    displayName: row.display_name,
  }));
}

// ---- push_subscriptions -----------------------------------------------

export async function getPushSubscriptionsForUser(
  db: D1Database,
  userId: string,
): Promise<PushSubscriptionRow[]> {
  const { results } = await db
    .prepare("SELECT * FROM push_subscriptions WHERE user_id = ?")
    .bind(userId)
    .all<PushSubscriptionRow>();
  return results ?? [];
}

export interface UpsertPushSubscriptionInput {
  id: string;
  userId: string;
  endpoint: string;
  p256dh: string;
  authKey: string;
  userAgent?: string | null;
}

export async function getPushSubscriptionByEndpoint(
  db: D1Database,
  endpoint: string,
): Promise<PushSubscriptionRow | null> {
  const row = await db
    .prepare("SELECT * FROM push_subscriptions WHERE endpoint = ?")
    .bind(endpoint)
    .first<PushSubscriptionRow>();
  return row ?? null;
}

/**
 * endpointをユニークキーとして upsert する（同一端末からの再登録に対応）。
 * 既存行の所有者が別人なら更新せず `"conflict"` を返す。
 */
export async function upsertPushSubscription(
  db: D1Database,
  input: UpsertPushSubscriptionInput,
): Promise<"ok" | "conflict"> {
  const existing = await getPushSubscriptionByEndpoint(db, input.endpoint);
  if (existing && existing.user_id !== input.userId) {
    return "conflict";
  }

  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth_key, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET
         p256dh = excluded.p256dh,
         auth_key = excluded.auth_key,
         user_agent = excluded.user_agent
       WHERE push_subscriptions.user_id = excluded.user_id`,
    )
    .bind(
      input.id,
      input.userId,
      input.endpoint,
      input.p256dh,
      input.authKey,
      input.userAgent ?? null,
      now,
    )
    .run();

  const stored = await getPushSubscriptionByEndpoint(db, input.endpoint);
  if (!stored || stored.user_id !== input.userId) {
    return "conflict";
  }
  return "ok";
}

export async function deletePushSubscriptionByEndpoint(
  db: D1Database,
  userId: string,
  endpoint: string,
): Promise<void> {
  await db
    .prepare(
      "DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?",
    )
    .bind(userId, endpoint)
    .run();
}

export async function deletePushSubscriptionById(
  db: D1Database,
  id: string,
): Promise<void> {
  await db.prepare("DELETE FROM push_subscriptions WHERE id = ?").bind(id).run();
}

// ---- app_notifications ------------------------------------------------

export interface AppNotificationRow {
  id: string;
  title: string;
  body: string;
  enabled: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

function toInAppNotification(row: AppNotificationRow): InAppNotification {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    enabled: Number(row.enabled) === 1,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listAppNotifications(
  db: D1Database,
): Promise<InAppNotification[]> {
  const { results } = await db
    .prepare(
      `SELECT id, title, body, enabled, created_by, created_at, updated_at
       FROM app_notifications
       ORDER BY created_at DESC, id DESC`,
    )
    .all<AppNotificationRow>();
  return (results ?? []).map(toInAppNotification);
}

export async function listEnabledAppNotifications(
  db: D1Database,
): Promise<InAppNotification[]> {
  const { results } = await db
    .prepare(
      `SELECT id, title, body, enabled, created_by, created_at, updated_at
       FROM app_notifications
       WHERE enabled = 1
       ORDER BY created_at DESC, id DESC`,
    )
    .all<AppNotificationRow>();
  return (results ?? []).map(toInAppNotification);
}

export async function getAppNotification(
  db: D1Database,
  id: string,
): Promise<InAppNotification | null> {
  const row = await db
    .prepare(
      `SELECT id, title, body, enabled, created_by, created_at, updated_at
       FROM app_notifications
       WHERE id = ?`,
    )
    .bind(id)
    .first<AppNotificationRow>();
  return row ? toInAppNotification(row) : null;
}

export interface CreateAppNotificationInput {
  id: string;
  title: string;
  body: string;
  enabled: boolean;
  createdBy: string;
}

export async function createAppNotification(
  db: D1Database,
  input: CreateAppNotificationInput,
): Promise<InAppNotification> {
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO app_notifications
        (id, title, body, enabled, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      input.id,
      input.title,
      input.body,
      input.enabled ? 1 : 0,
      input.createdBy,
      now,
      now,
    )
    .run();

  return {
    id: input.id,
    title: input.title,
    body: input.body,
    enabled: input.enabled,
    createdBy: input.createdBy,
    createdAt: now,
    updatedAt: now,
  };
}

export async function setAppNotificationEnabled(
  db: D1Database,
  id: string,
  enabled: boolean,
): Promise<InAppNotification | null> {
  const now = new Date().toISOString();
  const result = await db
    .prepare(
      `UPDATE app_notifications
       SET enabled = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(enabled ? 1 : 0, now, id)
    .run();

  if ((result.meta.changes ?? 0) === 0) return null;

  return getAppNotification(db, id);
}

export async function deleteAppNotification(
  db: D1Database,
  id: string,
): Promise<boolean> {
  const result = await db
    .prepare("DELETE FROM app_notifications WHERE id = ?")
    .bind(id)
    .run();
  return (result.meta.changes ?? 0) > 0;
}
