/** 作成・再試行直後に詳細で生成完了を待つトピック ID。 */
const waitingTopicIds = new Set<string>();

export function markDailyInputGenerationWaiting(topicId: string): void {
  waitingTopicIds.add(topicId);
}

export function clearDailyInputGenerationWaiting(topicId: string): void {
  waitingTopicIds.delete(topicId);
}

export function isDailyInputGenerationWaiting(topicId: string): boolean {
  return waitingTopicIds.has(topicId);
}
