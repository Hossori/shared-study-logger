/** 詳細画面の生成待ちポーリング間隔（ms）。待っていないときは false。 */
export function dailyInputGenerationPollIntervalMs(
  waiting: boolean,
): number | false {
  return waiting ? 2000 : false;
}

export type DailyInputGenerationWaitTopic = {
  lockedToday: boolean;
  generationInProgress: boolean;
  updatedAt: string;
  currentCount: number;
};

export type DailyInputGenerationWaitContext = {
  waiting: boolean;
  /** 再試行ボタンから生成結果を待っている間は true。作成直後は false。 */
  awaitingRetryOutcome: boolean;
  baseline: { updatedAt: string; currentCount: number } | null;
};

/** 生成待ちを終えてポーリングを止めるべきか。 */
export function shouldEndDailyInputGenerationWait(
  topic: DailyInputGenerationWaitTopic,
  ctx: DailyInputGenerationWaitContext,
): boolean {
  if (!ctx.waiting) {
    return false;
  }
  if (topic.lockedToday) {
    return true;
  }
  if (topic.generationInProgress) {
    return false;
  }
  if (ctx.awaitingRetryOutcome && ctx.baseline) {
    return (
      topic.updatedAt !== ctx.baseline.updatedAt ||
      topic.currentCount !== ctx.baseline.currentCount
    );
  }
  return true;
}
