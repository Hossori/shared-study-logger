import { DAILY_INPUT_MAX_ENABLED_TOPICS } from "@shared/daily-input";
import { ApiError } from "@/lib/api";

export function dailyInputErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 400) return "入力内容を確認してください。";
    if (error.status === 404) return "対象が見つかりません。";
    if (error.status === 409) {
      if (error.message === "topic_limit_reached") {
        return `有効なトピックは ${DAILY_INPUT_MAX_ENABLED_TOPICS} 件までです。`;
      }
      if (error.message === "not_retryable") {
        return "いまは再試行できません。";
      }
      if (error.message === "generation_in_progress") {
        return "生成中です。完了してから再度お試しください。";
      }
      if (error.message === "invalid_status") {
        return "この生成物は操作できません。";
      }
    }
  }
  return "操作に失敗しました。しばらくしてから再度お試しください。";
}
