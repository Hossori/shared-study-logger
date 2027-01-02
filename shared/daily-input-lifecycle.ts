/**
 * デイリーインプット生成物の状態と画面所属の純関数。
 */
export type DailyInputLifecycleStatus =
  "unread" | "read" | "archived" | "saved";

/**
 * D1 の topic 詳細セット条件（`AND` の右辺にそのまま付ける）。
 * `isTopicDetailInput` と同義。
 */
export const dailyInputTopicDetailSetSql = `(
  status = 'unread'
  OR status = 'read'
  OR (status = 'saved' AND topic_detail_visible = 1)
)`;

export function isTopicDetailInput(
  status: DailyInputLifecycleStatus,
  topicDetailVisible: boolean,
): boolean {
  if (status === "unread" || status === "read") {
    return true;
  }
  if (status === "saved") {
    return topicDetailVisible;
  }
  return false;
}

export function canMarkDailyInputRead(
  status: DailyInputLifecycleStatus,
): boolean {
  return status === "unread";
}

export function canSaveDailyInput(status: DailyInputLifecycleStatus): boolean {
  return status === "unread" || status === "read" || status === "archived";
}

export function canUnsaveDailyInput(
  status: DailyInputLifecycleStatus,
): boolean {
  return status === "saved";
}

/** 保存済み・アーカイブ一覧に付けるトピック名（削除済みは行が残った title をそのまま使う）。 */
export function resolveDailyInputTopicTitle(
  topicTitle: string | null | undefined,
): string {
  if (topicTitle != null && topicTitle.trim().length > 0) {
    return topicTitle;
  }
  return "（トピック不明）";
}
