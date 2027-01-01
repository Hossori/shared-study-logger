/** 作成・再試行直後に詳細で生成完了を待つトピック ID。 */
const waitingTopicIds = new Set<string>();
const listeners = new Set<() => void>();

function emitWaitingChange(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeDailyInputGenerationWaiting(
  listener: () => void,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function markDailyInputGenerationWaiting(topicId: string): void {
  waitingTopicIds.add(topicId);
  emitWaitingChange();
}

export function clearDailyInputGenerationWaiting(topicId: string): void {
  if (!waitingTopicIds.delete(topicId)) {
    return;
  }
  emitWaitingChange();
}

export function isDailyInputGenerationWaiting(topicId: string): boolean {
  return waitingTopicIds.has(topicId);
}
