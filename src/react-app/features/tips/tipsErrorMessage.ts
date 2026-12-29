import { ApiError } from "@/lib/api";

export function tipsErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 400) return "入力内容を確認してください。";
    if (error.status === 404) return "対象が見つかりません。";
    if (error.status === 409) {
      if (error.message === "prompt_limit_reached") {
        return "有効な prompt は 3 件までです。";
      }
      if (error.message === "not_retryable") {
        return "いまは再試行できません。";
      }
      if (error.message === "invalid_status") {
        return "この tips は操作できません。";
      }
    }
  }
  return "操作に失敗しました。しばらくしてから再度お試しください。";
}
