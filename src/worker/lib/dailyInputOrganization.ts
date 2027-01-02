/**
 * 06:00 JST の整理（期限切れ削除・既読のアーカイブ・詳細の保存済み除去）。
 * 生成や Queue は扱わない。
 */
import { formatJstDate } from "@shared/daily-input";
import {
  currentJstDate,
  getDailyInputTopicRow,
  hasDailyInputGenerationLock,
  hideAllSavedFromTopicDetail,
  listEnabledDailyInputTopicIds,
  archiveReadInputsForTopic,
  purgeExpiredArchivedInputs,
} from "./dailyInputDb";

export async function shouldSkipDailyOrganizationForTopic(
  db: D1Database,
  topicId: string,
  jstDate: string,
): Promise<boolean> {
  const row = await getDailyInputTopicRow(db, topicId);
  if (!row || Number(row.enabled) !== 1) {
    return true;
  }
  const createdJstDate = formatJstDate(new Date(row.created_at));
  if (createdJstDate !== jstDate) {
    return false;
  }
  return hasDailyInputGenerationLock(db, topicId, jstDate);
}

export async function organizeTopicForDaily(
  db: D1Database,
  topicId: string,
  now: Date = new Date(),
): Promise<void> {
  await archiveReadInputsForTopic(db, topicId, now);
  await hideAllSavedFromTopicDetail(db, topicId);
}

export async function processDailyInputOrganization(
  env: Pick<Env, "DB">,
  now: Date = new Date(),
): Promise<void> {
  await purgeExpiredArchivedInputs(env.DB, now);
  const jstDate = currentJstDate(now);
  const topicIds = await listEnabledDailyInputTopicIds(env.DB);
  for (const topicId of topicIds) {
    if (await shouldSkipDailyOrganizationForTopic(env.DB, topicId, jstDate)) {
      continue;
    }
    await organizeTopicForDaily(env.DB, topicId, now);
  }
}