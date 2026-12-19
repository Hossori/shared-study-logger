/**
 * 平面ドラムロールのスクロール位置。分はアナログ時計と同じ 5 分刻み。
 * 58–59 分は時を繰り上げず、同じ列の 55 分へ寄せて見せる。
 */
import { CLOCK_MINUTE_STEP, CLOCK_MINUTES } from "./analogClockUtils";

export const DRUM_HOURS = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21,
  22, 23,
] as const;

export const DRUM_MINUTES = CLOCK_MINUTES;

/** 行の高さ。スクロール計算と描画で同じ px を使う。 */
export const DRUM_ITEM_HEIGHT_PX = 36;

export const DRUM_VISIBLE_COUNT = 5;

/** 同じ列を3周描き、中央の周だけを見せて端でずらす。 */
export const DRUM_LOOP_COPIES = 3;

/** 0–59 分を、時を動かさない範囲の 5 分へ丸める。 */
export function nearestDrumMinute(minute: number): number {
  const snapped = Math.round(minute / CLOCK_MINUTE_STEP) * CLOCK_MINUTE_STEP;
  if (snapped >= 60) return DRUM_MINUTES[DRUM_MINUTES.length - 1];
  if (snapped <= 0) return 0;
  return snapped;
}

/** 値そのもの、無ければ最も近い項目のインデックス。 */
export function drumValueIndex(
  values: readonly number[],
  value: number,
): number {
  const exact = values.indexOf(value);
  if (exact >= 0) return exact;
  let best = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let index = 0; index < values.length; index += 1) {
    const distance = Math.abs(values[index] - value);
    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  }
  return best;
}

/** 中央に来ている行。itemHeight が 0 以下なら 0。 */
export function drumIndexFromScroll(
  scrollTop: number,
  itemHeight: number,
  count: number,
): number {
  if (itemHeight <= 0 || count <= 0) return 0;
  const index = Math.round(scrollTop / itemHeight);
  return Math.min(count - 1, Math.max(0, index));
}

/** 論理行を、3周のうち中央の周のスクロール行にする。 */
export function drumLoopScrollIndex(
  logicalIndex: number,
  count: number,
): number {
  if (count <= 0) return 0;
  const normalized = ((logicalIndex % count) + count) % count;
  return count + normalized;
}

/** スクロール位置を 0..count-1 の行に戻す。 */
export function drumLogicalIndexFromScroll(
  scrollTop: number,
  itemHeight: number,
  count: number,
): number {
  if (itemHeight <= 0 || count <= 0) return 0;
  const raw = Math.round(scrollTop / itemHeight);
  return ((raw % count) + count) % count;
}

/**
 * 中央の周から外れたら、同じ見た目のまま中央の周へ戻した scrollTop を返す。
 * 1周を超えていても、中央に入るまで繰り返す。中央にいるときは null。
 */
export function drumLoopShiftScrollTop(
  scrollTop: number,
  itemHeight: number,
  count: number,
): number | null {
  if (itemHeight <= 0 || count <= 0) return null;
  const cycle = count * itemHeight;
  let next = scrollTop;
  let guard = 0;
  while (next < cycle && guard < 32) {
    next += cycle;
    guard += 1;
  }
  while (next >= cycle * 2 && guard < 32) {
    next -= cycle;
    guard += 1;
  }
  return next === scrollTop ? null : next;
}

/** 最も近い行の scrollTop。 */
export function drumSnapScrollTop(
  scrollTop: number,
  itemHeight: number,
): number {
  if (itemHeight <= 0) return 0;
  return Math.round(scrollTop / itemHeight) * itemHeight;
}
