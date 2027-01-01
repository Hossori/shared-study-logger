import { describe, expect, it } from "vitest";
import { countGraphemeClusters, truncateGraphemeClusters } from "@shared/grapheme";
import {
  DAILY_INPUT_STORED_BODY_MAX_GRAPHEMES,
  DAILY_INPUT_STORED_BODY_MAX_SQLITE_LENGTH,
  DAILY_INPUT_STORED_TITLE_MAX_GRAPHEMES,
  DAILY_INPUT_STORED_TITLE_MAX_SQLITE_LENGTH,
  DAILY_INPUT_TOPIC_BODY_MAX_GRAPHEMES,
  DAILY_INPUT_TOPIC_TITLE_MAX_GRAPHEMES,
  formatJstDate,
  isBeforeDailyCronJst,
  isGraphemeCountInRange,
  offsetJstDate,
  parseGeneratedInputItemsJson,
  prepareGeneratedInputItemForStorage,
  validateGeneratedInputItemsContent,
} from "@shared/daily-input";

function repeatGrapheme(character: string, count: number): string {
  return character.repeat(count);
}

describe("prepareGeneratedInputItemForStorage", () => {
  it("truncates title and body to DB limits by grapheme", () => {
    const title = repeatGrapheme("題", DAILY_INPUT_STORED_TITLE_MAX_GRAPHEMES + 5);
    const body = repeatGrapheme("文", DAILY_INPUT_STORED_BODY_MAX_GRAPHEMES + 10);
    const prepared = prepareGeneratedInputItemForStorage({ title, body });
    expect(prepared).not.toBeNull();
    expect(countGraphemeClusters(prepared!.title)).toBe(
      DAILY_INPUT_STORED_TITLE_MAX_GRAPHEMES,
    );
    expect(countGraphemeClusters(prepared!.body)).toBe(
      DAILY_INPUT_STORED_BODY_MAX_GRAPHEMES,
    );
  });

  it("drops empty title or body after trim", () => {
    expect(prepareGeneratedInputItemForStorage({ title: "  ", body: "本文" })).toBeNull();
  });

  it("fits within D1 CHECK after truncating ZWJ emoji at stored limits", () => {
    const family = "👨‍👩‍👧‍👦";
    const sqliteLength = (text: string) => [...text].length;
    const title = truncateGraphemeClusters(
      family.repeat(DAILY_INPUT_STORED_TITLE_MAX_GRAPHEMES + 5),
      DAILY_INPUT_STORED_TITLE_MAX_GRAPHEMES,
    );
    const body = truncateGraphemeClusters(
      family.repeat(DAILY_INPUT_STORED_BODY_MAX_GRAPHEMES + 5),
      DAILY_INPUT_STORED_BODY_MAX_GRAPHEMES,
    );
    expect(sqliteLength(title)).toBeLessThanOrEqual(
      DAILY_INPUT_STORED_TITLE_MAX_SQLITE_LENGTH,
    );
    expect(sqliteLength(body)).toBeLessThanOrEqual(
      DAILY_INPUT_STORED_BODY_MAX_SQLITE_LENGTH,
    );
    expect(countGraphemeClusters(family)).toBe(1);
    expect(sqliteLength(family)).toBe(7);
  });
});

describe("validateGeneratedInputItemsContent", () => {
  it("returns empty array when JSON shape is invalid", () => {
    expect(validateGeneratedInputItemsContent('{"inputs":[{"title":"題"}]}')).toEqual(
      [],
    );
  });

  it("keeps duplicate titles and URL-like text", () => {
    const content = JSON.stringify({
      inputs: [
        { title: "重複", body: "本文1 https://example.com" },
        { title: "重複", body: "本文2" },
      ],
    });
    expect(validateGeneratedInputItemsContent(content)).toHaveLength(2);
  });
});

describe("truncateGraphemeClusters", () => {
  it("preserves text within the limit", () => {
    expect(truncateGraphemeClusters("あいう", 5)).toBe("あいう");
    expect(truncateGraphemeClusters("あいう", 2)).toBe("あい");
  });
});

describe("topic form limits", () => {
  it("keeps topic title and content limits at 40 and 500", () => {
    expect(DAILY_INPUT_TOPIC_TITLE_MAX_GRAPHEMES).toBe(40);
    expect(DAILY_INPUT_TOPIC_BODY_MAX_GRAPHEMES).toBe(500);
    expect(
      isGraphemeCountInRange(repeatGrapheme("a", 40), 1, 40),
    ).toBe(true);
    expect(
      isGraphemeCountInRange(repeatGrapheme("a", 500), 1, 500),
    ).toBe(true);
  });
});

describe("JST helpers", () => {
  it("offsets JST calendar dates", () => {
    expect(offsetJstDate("2026-01-01", 1)).toBe("2026-01-02");
    expect(offsetJstDate("2026-01-01", -1)).toBe("2025-12-31");
  });

  it("formats JST dates", () => {
    expect(formatJstDate(new Date("2026-01-01T00:00:00+09:00"))).toBe(
      "2026-01-01",
    );
  });

  it("detects pre-06:00 JST window", () => {
    expect(
      isBeforeDailyCronJst(new Date("2026-01-01T05:30:00+09:00")),
    ).toBe(true);
    expect(
      isBeforeDailyCronJst(new Date("2026-01-01T06:00:00+09:00")),
    ).toBe(false);
  });
});

describe("parseGeneratedInputItemsJson", () => {
  it("parses fenced JSON with inputs array", () => {
    const result = parseGeneratedInputItemsJson(
      '```json\n{"inputs":[{"title":"a","body":"b"}]}\n```',
    );
    expect(result).toEqual({ ok: true, inputs: [{ title: "a", body: "b" }] });
  });
});