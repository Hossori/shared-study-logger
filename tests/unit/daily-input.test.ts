import { describe, expect, it } from "vitest";
import { countGraphemeClusters } from "@shared/grapheme";
import {
  DAILY_INPUT_GENERATED_BODY_MAX_GRAPHEMES_EXCLUDING_URLS,
  DAILY_INPUT_GENERATED_BODY_MAX_GRAPHEMES_INCLUDING_URLS,
  DAILY_INPUT_GENERATED_TITLE_MAX_GRAPHEMES,
  DAILY_INPUT_TOPIC_BODY_MAX_GRAPHEMES,
  DAILY_INPUT_TOPIC_TITLE_MAX_GRAPHEMES,
  countGraphemeClustersExcludingUrls,
  extractDisallowedSchemeUrls,
  extractHttpUrls,
  formatJstDate,
  isDuplicateGeneratedInputItem,
  isGeneratedInputItemWithinLimits,
  isGraphemeCountInRange,
  normalizeInputBodyForDuplicate,
  normalizeInputText,
  parseGeneratedInputItemsJson,
  selectSavableGeneratedInputItems,
  stripHttpUrls,
  validateGeneratedInputItemsContent,
  type GeneratedInputItem,
} from "@shared/daily-input";

function inputItem(title: string, body: string): GeneratedInputItem {
  return { title, body };
}

function repeatGrapheme(character: string, count: number): string {
  return character.repeat(count);
}

describe("extractHttpUrls", () => {
  it("extracts http and https URLs until whitespace", () => {
    expect(
      extractHttpUrls(
        "See https://example.com/a and http://example.org/b next",
      ),
    ).toEqual(["https://example.com/a", "http://example.org/b"]);
  });

  it("does not include trailing punctuation in the URL", () => {
    expect(extractHttpUrls("詳細は https://example.com/path.")).toEqual([
      "https://example.com/path",
    ]);
    expect(extractHttpUrls("見て https://example.com/path, ね")).toEqual([
      "https://example.com/path",
    ]);
    expect(extractHttpUrls("(https://example.com/path)")).toEqual([
      "https://example.com/path",
    ]);
    expect(extractHttpUrls("参照 https://example.com/path、")).toEqual([
      "https://example.com/path",
    ]);
    expect(extractHttpUrls("「https://example.com/path」")).toEqual([
      "https://example.com/path",
    ]);
  });

  it("extracts a URL that ends at the end of the string", () => {
    expect(extractHttpUrls("リンク https://example.com/end")).toEqual([
      "https://example.com/end",
    ]);
  });
});

describe("stripHttpUrls and URL-excluded counts", () => {
  it("removes URLs and keeps trailing punctuation", () => {
    expect(stripHttpUrls("詳細は https://example.com/path.")).toBe("詳細は .");
  });

  it("counts graphemes after excluding URLs", () => {
    const text = "短い本文 https://example.com/very/long/path";
    expect(countGraphemeClustersExcludingUrls(text)).toBe(
      countGraphemeClusters("短い本文 "),
    );
    expect(countGraphemeClusters(text)).toBeGreaterThan(
      countGraphemeClustersExcludingUrls(text),
    );
  });
});

describe("extractDisallowedSchemeUrls", () => {
  it("returns non-http schemes and ignores http(s)", () => {
    expect(
      extractDisallowedSchemeUrls(
        "ftp://example.com と https://ok.example と javascript://alert",
      ),
    ).toEqual(["ftp://example.com", "javascript://alert"]);
  });
});

describe("normalizeInputText", () => {
  it("applies NFKC, trim, whitespace collapse, and ASCII lowercasing", () => {
    expect(normalizeInputText("  ＡＢＣ　学習\nTips  ")).toBe("abc 学習 tips");
  });

  it("does not lowercase non-ASCII letters", () => {
    expect(normalizeInputText("Café")).toBe("café");
  });
});

describe("normalizeInputBodyForDuplicate", () => {
  it("strips URLs before normalizing the body", () => {
    expect(
      normalizeInputBodyForDuplicate(
        "  同じ本文  https://example.com/a  です。 ",
      ),
    ).toBe("同じ本文 です。");
  });
});

describe("isDuplicateGeneratedInputItem", () => {
  const existing = [inputItem("Focus Timer", "短い休憩を入れる")];

  it("treats a normalized title match as a duplicate", () => {
    expect(
      isDuplicateGeneratedInputItem(inputItem("  focus   timer ", "別の本文"), existing),
    ).toBe(true);
  });

  it("treats a normalized body match as a duplicate even when URLs differ", () => {
    expect(
      isDuplicateGeneratedInputItem(
        inputItem("別題", "短い休憩を入れる https://example.com"),
        existing,
      ),
    ).toBe(true);
  });

  it("keeps a tip whose title and body both differ", () => {
    expect(
      isDuplicateGeneratedInputItem(inputItem("別題", "別の本文"), existing),
    ).toBe(false);
  });
});

describe("formatJstDate", () => {
  it("formats the Asia/Tokyo calendar date", () => {
    expect(formatJstDate(new Date("2026-12-28T14:59:59.000Z"))).toBe(
      "2026-12-28",
    );
    expect(formatJstDate(new Date("2026-12-28T15:00:00.000Z"))).toBe(
      "2026-12-29",
    );
  });

  it("returns null for an invalid Date", () => {
    expect(formatJstDate(new Date("not-a-date"))).toBeNull();
  });
});

describe("topic grapheme limits", () => {
  it("counts topic title and body without excluding URLs", () => {
    const title = repeatGrapheme("あ", DAILY_INPUT_TOPIC_TITLE_MAX_GRAPHEMES);
    const url = "https://ex.com";
    const body = `${repeatGrapheme("い", DAILY_INPUT_TOPIC_BODY_MAX_GRAPHEMES - countGraphemeClusters(url))}${url}`;
    expect(isGraphemeCountInRange(title, 1, DAILY_INPUT_TOPIC_TITLE_MAX_GRAPHEMES)).toBe(
      true,
    );
    expect(
      isGraphemeCountInRange(`${title}あ`, 1, DAILY_INPUT_TOPIC_TITLE_MAX_GRAPHEMES),
    ).toBe(false);
    expect(countGraphemeClusters(body)).toBe(DAILY_INPUT_TOPIC_BODY_MAX_GRAPHEMES);
    expect(
      isGraphemeCountInRange(body, 1, DAILY_INPUT_TOPIC_BODY_MAX_GRAPHEMES),
    ).toBe(true);
  });
});

describe("isGeneratedInputItemWithinLimits", () => {
  it("accepts a tip within title, body, and URL limits", () => {
    expect(
      isGeneratedInputItemWithinLimits(
        inputItem("復習の間隔", "間違えた問題を翌日にもう一度解く。"),
      ),
    ).toBe(true);
  });

  it("rejects a generated title that contains a URL", () => {
    expect(
      isGeneratedInputItemWithinLimits(
        inputItem("See https://example.com", "本文は十分に長い学習メモです。"),
      ),
    ).toBe(false);
  });

  it("rejects a generated title over 40 graphemes", () => {
    expect(
      isGeneratedInputItemWithinLimits(
        inputItem(
          repeatGrapheme("あ", DAILY_INPUT_GENERATED_TITLE_MAX_GRAPHEMES + 1),
          "本文は十分に長い学習メモです。",
        ),
      ),
    ).toBe(false);
  });

  it("rejects a body over 160 graphemes after excluding URLs", () => {
    expect(
      isGeneratedInputItemWithinLimits(
        inputItem(
          "上限超過",
          `${repeatGrapheme("あ", DAILY_INPUT_GENERATED_BODY_MAX_GRAPHEMES_EXCLUDING_URLS + 1)} https://example.com`,
        ),
      ),
    ).toBe(false);
  });

  it("accepts a body of 160 graphemes excluding URLs when the stored length is within 400", () => {
    const body = `${repeatGrapheme("あ", DAILY_INPUT_GENERATED_BODY_MAX_GRAPHEMES_EXCLUDING_URLS)}https://example.com`;
    expect(countGraphemeClusters(body)).toBeLessThanOrEqual(
      DAILY_INPUT_GENERATED_BODY_MAX_GRAPHEMES_INCLUDING_URLS,
    );
    expect(isGeneratedInputItemWithinLimits(inputItem("上限ちょうど", body))).toBe(true);
  });

  it("rejects a body over 400 graphemes including URLs", () => {
    const url = `https://example.com/${"a".repeat(250)}`;
    const body = `${repeatGrapheme("あ", 150)} ${url}`;
    expect(countGraphemeClustersExcludingUrls(body)).toBeLessThanOrEqual(
      DAILY_INPUT_GENERATED_BODY_MAX_GRAPHEMES_EXCLUDING_URLS,
    );
    expect(countGraphemeClusters(body)).toBeGreaterThan(
      DAILY_INPUT_GENERATED_BODY_MAX_GRAPHEMES_INCLUDING_URLS,
    );
    expect(isGeneratedInputItemWithinLimits(inputItem("保存上限", body))).toBe(false);
  });

  it("rejects more than two URLs", () => {
    expect(
      isGeneratedInputItemWithinLimits(
        inputItem(
          "リンク過多",
          "参考 https://a.example https://b.example https://c.example",
        ),
      ),
    ).toBe(false);
  });

  it("rejects a non-http scheme", () => {
    expect(
      isGeneratedInputItemWithinLimits(
        inputItem("不正スキーム", "参考 ftp://example.com/file"),
      ),
    ).toBe(false);
  });
});

const VALID_INPUTS_JSON = JSON.stringify({
  inputs: [
    { title: "分散学習", body: "同じ内容を日を分けて復習すると定着しやすい。" },
    { title: "想起練習", body: "見ずに思い出す練習は再読より記憶に残る。" },
    { title: "睡眠", body: "学習後の睡眠は記憶の整理を助ける。" },
  ],
});

describe("parseGeneratedInputItemsJson", () => {
  it("parses the worker fixture JSON", () => {
    expect(parseGeneratedInputItemsJson(VALID_INPUTS_JSON).ok).toBe(true);
  });

  it("parses a bare JSON payload", () => {
    expect(
      parseGeneratedInputItemsJson(
        JSON.stringify({
          inputs: [{ title: "題", body: "本文です。" }],
        }),
      ),
    ).toEqual({
      ok: true,
      inputs: [{ title: "題", body: "本文です。" }],
    });
  });

  it("extracts JSON from a fenced model response", () => {
    expect(
      parseGeneratedInputItemsJson(
        '```json\n{"inputs":[{"title":"題","body":"本文です。"}]}\n```',
      ),
    ).toEqual({
      ok: true,
      inputs: [{ title: "題", body: "本文です。" }],
    });
  });

  it("rejects a payload missing inputs", () => {
    expect(parseGeneratedInputItemsJson("{}")).toEqual({ ok: false });
  });

  it("rejects an input missing title or body", () => {
    expect(
      parseGeneratedInputItemsJson(
        JSON.stringify({ inputs: [{ title: "題" }] }),
      ),
    ).toEqual({ ok: false });
    expect(
      parseGeneratedInputItemsJson(
        JSON.stringify({ inputs: [{ body: "本文" }] }),
      ),
    ).toEqual({ ok: false });
  });
});

describe("selectSavableGeneratedInputItems", () => {
  it("drops invalid, existing-duplicate, and in-batch duplicate inputs", () => {
    const existing = [inputItem("既存題", "既存の本文です。")];
    const selected = selectSavableGeneratedInputItems(
      [
        inputItem("既存題", "新しい本文です。"),
        inputItem("新規題", "保存できる本文です。"),
        inputItem("新規題", "別の本文でも題が同じです。"),
        inputItem("長すぎる題名".repeat(10), "本文です。"),
        inputItem("もう一件", "保存できる本文です。"),
      ],
      existing,
    );

    expect(selected).toEqual([inputItem("新規題", "保存できる本文です。")]);
  });
});

describe("validateGeneratedInputItemsContent", () => {
  it("returns an empty list when JSON is missing required fields", () => {
    expect(validateGeneratedInputItemsContent('{"inputs":[{"title":"題"}]}')).toEqual(
      [],
    );
  });

  it("keeps only unique inputs that satisfy the limits", () => {
    const content = JSON.stringify({
      inputs: [
        { title: "復習", body: "間違えた問題を翌日にもう一度解く。" },
        { title: "復習", body: "同じ題の繰り返し。" },
        {
          title: "上限超過",
          body: repeatGrapheme(
            "あ",
            DAILY_INPUT_GENERATED_BODY_MAX_GRAPHEMES_EXCLUDING_URLS + 1,
          ),
        },
      ],
    });

    expect(validateGeneratedInputItemsContent(content)).toEqual([
      { title: "復習", body: "間違えた問題を翌日にもう一度解く。" },
    ]);
  });
});
