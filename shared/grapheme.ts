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
