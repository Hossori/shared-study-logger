/**
 * デイリーインプット の文字数・URL・重複・JST 日付・生成 JSON 検証。
 * Worker とフォームが同じ規則を使うための純関数。
 */
import { z } from "zod";
import { countGraphemeClusters, truncateGraphemeClusters } from "./grapheme";

export { countGraphemeClusters } from "./grapheme";

export const DAILY_INPUT_TOPIC_TITLE_MIN_GRAPHEMES = 1;
export const DAILY_INPUT_TOPIC_TITLE_MAX_GRAPHEMES = 40;
export const DAILY_INPUT_TOPIC_BODY_MIN_GRAPHEMES = 1;
export const DAILY_INPUT_TOPIC_BODY_MAX_GRAPHEMES = 500;

export const DAILY_INPUT_GENERATED_TITLE_MIN_GRAPHEMES = 1;
export const DAILY_INPUT_GENERATED_TITLE_MAX_GRAPHEMES = 40;
export const DAILY_INPUT_GENERATED_BODY_MIN_GRAPHEMES_EXCLUDING_URLS = 1;
export const DAILY_INPUT_GENERATED_BODY_MAX_GRAPHEMES_EXCLUDING_URLS = 160;
export const DAILY_INPUT_GENERATED_BODY_MAX_GRAPHEMES_INCLUDING_URLS = 400;
export const DAILY_INPUT_GENERATED_URL_MAX_COUNT = 2;

/** INSERT 前の DB 側上限（書記素）。超過分は末尾から切る。 */
export const DAILY_INPUT_STORED_TITLE_MAX_GRAPHEMES = 200;
export const DAILY_INPUT_STORED_BODY_MAX_GRAPHEMES = 2000;

export const DAILY_INPUT_TIME_ZONE = "Asia/Tokyo";

/** URL 末尾から除く約物。計画の `.,)、」`。 */
const URL_TRAILING_PUNCTUATION = new Set([".", ",", ")", "、", "」"]);

const HTTP_URL_PATTERN = /https?:\/\/[^\s]+/gi;
const SCHEME_URL_PATTERN = /[A-Za-z][A-Za-z0-9+.-]*:\/\/[^\s]+/g;

const jstDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: DAILY_INPUT_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export type GeneratedInputItem = {
  title: string;
  body: string;
};

export type GeneratedInputItemsParseResult =
  { ok: true; inputs: GeneratedInputItem[] } | { ok: false };

export const GeneratedInputItemSchema = z.object({
  title: z.string(),
  body: z.string(),
});

export const GeneratedInputItemsPayloadSchema = z.object({
  inputs: z.array(GeneratedInputItemSchema),
});

function trimUrlTrailingPunctuation(raw: string): string {
  let end = raw.length;
  while (end > 0 && URL_TRAILING_PUNCTUATION.has(raw[end - 1]!)) {
    end -= 1;
  }
  return raw.slice(0, end);
}

function isHttpOrHttpsUrl(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

/** `https?://` から空白または文末までの URL を抜き出す。末尾の `.,)、」` は含めない。 */
export function extractHttpUrls(text: string): string[] {
  const urls: string[] = [];
  for (const match of text.matchAll(HTTP_URL_PATTERN)) {
    const trimmed = trimUrlTrailingPunctuation(match[0]);
    if (trimmed.length > 0) {
      urls.push(trimmed);
    }
  }
  return urls;
}

/**
 * `http` / `https` 以外の `scheme://` を抜き出す。
 * 生成物ではこれらを保存しない。
 */
export function extractDisallowedSchemeUrls(text: string): string[] {
  const urls: string[] = [];
  for (const match of text.matchAll(SCHEME_URL_PATTERN)) {
    const trimmed = trimUrlTrailingPunctuation(match[0]);
    if (trimmed.length > 0 && !isHttpOrHttpsUrl(trimmed)) {
      urls.push(trimmed);
    }
  }
  return urls;
}

/** http / https URL を除いた文字列。末尾約物は残す。 */
export function stripHttpUrls(text: string): string {
  return text.replace(HTTP_URL_PATTERN, (matched) => {
    const url = trimUrlTrailingPunctuation(matched);
    return matched.slice(url.length);
  });
}

/** URL を除いた書記素クラスタ数。生成物本文の上限判定に使う。 */
export function countGraphemeClustersExcludingUrls(text: string): number {
  return countGraphemeClusters(stripHttpUrls(text));
}

export function isGraphemeCountInRange(
  text: string,
  min: number,
  max: number,
): boolean {
  const count = countGraphemeClusters(text);
  return count >= min && count <= max;
}

/**
 * 重複判定用の正規化。NFKC、trim、連続空白の圧縮、ASCII の小文字化。
 */
export function normalizeInputText(text: string): string {
  return text
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[A-Z]/g, (character) => character.toLowerCase());
}

/** 本文は URL を除いてから正規化する。 */
export function normalizeInputBodyForDuplicate(body: string): string {
  return normalizeInputText(stripHttpUrls(body));
}

export function isDuplicateGeneratedInputItem(
  candidate: GeneratedInputItem,
  existing: readonly GeneratedInputItem[],
): boolean {
  const title = normalizeInputText(candidate.title);
  const body = normalizeInputBodyForDuplicate(candidate.body);
  return existing.some((item) => {
    return (
      normalizeInputText(item.title) === title ||
      normalizeInputBodyForDuplicate(item.body) === body
    );
  });
}

/** `Asia/Tokyo` の `YYYY-MM-DD`。不正な Date は `null`。 */
export function formatJstDate(instant: Date): string | null {
  if (Number.isNaN(instant.getTime())) {
    return null;
  }
  return jstDateFormatter.format(instant);
}

/** JST の `YYYY-MM-DD` を days 日ずらす。 */
export function offsetJstDate(jstDate: string, days: number): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(jstDate)) {
    return null;
  }
  const instant = new Date(`${jstDate}T00:00:00+09:00`);
  if (Number.isNaN(instant.getTime())) {
    return null;
  }
  instant.setUTCDate(instant.getUTCDate() + days);
  return formatJstDate(instant);
}

/** 当日 06:00 JST の Cron より前か（00:00〜05:59 JST）。 */
export function isBeforeDailyCronJst(instant: Date = new Date()): boolean {
  const hour = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: DAILY_INPUT_TIME_ZONE,
      hour: "numeric",
      hourCycle: "h23",
    }).format(instant),
  );
  return hour < 6;
}

function extractJsonCandidate(content: string): string | null {
  const trimmed = content.trim();
  if (trimmed.length === 0) {
    return null;
  }

  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const unfenced = fenced ? fenced[1]!.trim() : trimmed;
  if (unfenced.length === 0) {
    return null;
  }

  if (unfenced.startsWith("{") || unfenced.startsWith("[")) {
    return unfenced;
  }

  const start = unfenced.indexOf("{");
  const end = unfenced.lastIndexOf("}");
  if (start === -1 || end <= start) {
    return null;
  }
  return unfenced.slice(start, end + 1);
}

/** モデル本文から JSON を取り出し、`{ inputs: [{ title, body }] }` として検証する。 */
export function parseGeneratedInputItemsJson(
  content: string,
): GeneratedInputItemsParseResult {
  const candidate = extractJsonCandidate(content);
  if (candidate === null) {
    return { ok: false };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    return { ok: false };
  }

  const result = GeneratedInputItemsPayloadSchema.safeParse(parsed);
  if (!result.success) {
    return { ok: false };
  }

  return { ok: true, inputs: result.data.inputs };
}

/** 保存前に題名・本文を trim し、DB 上限で末尾切り詰め。空なら null。 */
export function prepareGeneratedInputItemForStorage(
  item: GeneratedInputItem,
): GeneratedInputItem | null {
  const title = truncateGraphemeClusters(
    item.title.trim(),
    DAILY_INPUT_STORED_TITLE_MAX_GRAPHEMES,
  );
  const body = truncateGraphemeClusters(
    item.body.trim(),
    DAILY_INPUT_STORED_BODY_MAX_GRAPHEMES,
  );
  if (title.length === 0 || body.length === 0) {
    return null;
  }
  return { title, body };
}

/**
 * モデル本文から JSON として取れる生成物を返す。
 * 文字数・URL・重複では捨てない。空題名・空本文だけ除外する。
 */
export function validateGeneratedInputItemsContent(
  content: string,
): GeneratedInputItem[] {
  const parsed = parseGeneratedInputItemsJson(content);
  if (!parsed.ok) {
    return [];
  }

  const items: GeneratedInputItem[] = [];
  for (const item of parsed.inputs) {
    const prepared = prepareGeneratedInputItemForStorage(item);
    if (prepared) {
      items.push(prepared);
    }
  }
  return items;
}
