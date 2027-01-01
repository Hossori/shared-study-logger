/**
 * 画面と同じ文字数の数え方。フォーム表示と Worker 検証で共有する。
 */
const graphemeSegmenter = new Intl.Segmenter("ja", { granularity: "grapheme" });

/** 文字列の文字数を返す。空文字は 0。 */
export function countGraphemeClusters(text: string): number {
  if (text.length === 0) {
    return 0;
  }

  return Array.from(graphemeSegmenter.segment(text)).length;
}

/** 文字数で先頭 max 文字だけ残す。max が 0 以下なら空文字。 */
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
