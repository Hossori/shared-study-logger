/**
 * デイリーインプット の文字数・JST 日付・生成 JSON 検証。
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

/** INSERT 前の DB 側上限（書記素）。超過分は末尾から切る。 */
export const DAILY_INPUT_STORED_TITLE_MAX_GRAPHEMES = 200;
export const DAILY_INPUT_STORED_BODY_MAX_GRAPHEMES = 2000;

export const DAILY_INPUT_TIME_ZONE = "Asia/Tokyo";

/** URL 末尾から除く約物。 */
const URL_TRAILING_PUNCTUATION = new Set([".", ",", ")", "、", "」"]);

const HTTP_URL_PATTERN = /https?:\/\/[^\s]+/gi;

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

export function isGraphemeCountInRange(
  text: string,
  min: number,
  max: number,
): boolean {
  const count = countGraphemeClusters(text);
  return count >= min && count <= max;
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
