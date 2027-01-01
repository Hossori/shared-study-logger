/**
 * 書記素クラスタ数。フォーム表示と Worker 検証で同じ数え方を使う。
 */
const graphemeSegmenter = new Intl.Segmenter("ja", { granularity: "grapheme" });

/** 文字列の書記素クラスタ数を返す。空文字は 0。 */
export function countGraphemeClusters(text: string): number {
  if (text.length === 0) {
    return 0;
  }

  return Array.from(graphemeSegmenter.segment(text)).length;
}

/** 書記素クラスタ単位で先頭 max 件だけ残す。max が 0 以下なら空文字。 */
export function truncateGraphemeClusters(text: string, max: number): string {
  if (max <= 0) {
    return "";
  }
  if (text.length === 0) {
    return "";
  }

  const segments = Array.from(
    graphemeSegmenter.segment(text),
    (part) => part.segment,
  );
  if (segments.length <= max) {
    return text;
  }
  return segments.slice(0, max).join("");
}
