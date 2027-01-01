import { useSyncExternalStore } from "react";
import {
  isDailyInputGenerationWaiting,
  subscribeDailyInputGenerationWaiting,
} from "./generationWait";

export function useDailyInputGenerationWaiting(topicId: string): boolean {
  return useSyncExternalStore(
    subscribeDailyInputGenerationWaiting,
    () => isDailyInputGenerationWaiting(topicId),
    () => false,
  );
}
