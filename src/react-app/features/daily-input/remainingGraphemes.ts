/**
 * prompt フォームの残り書記素数。数え方は Worker と同じ共有関数を使う。
 */
import { countGraphemeClusters } from "@shared/daily-input";

export function remainingGraphemes(text: string, max: number): number {
  return max - countGraphemeClusters(text);
}

export function remainingGraphemesLabel(text: string, max: number): string {
  const remaining = remainingGraphemes(text, max);
  if (remaining < 0) {
    return `${-remaining} 文字超過`;
  }
  return `残り ${remaining} 文字`;
}
