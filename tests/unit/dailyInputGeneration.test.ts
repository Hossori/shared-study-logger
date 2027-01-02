import { describe, expect, it } from "vitest";
import {
  buildDailyInputGenerationMessages,
  parseDailyInputQueueMessage,
} from "../../src/worker/lib/dailyInputGeneration";
import {
  DAILY_INPUT_PROMPT_BODY_TARGET_MAX,
  DAILY_INPUT_PROMPT_BODY_TARGET_MIN,
  DAILY_INPUT_PROMPT_TITLE_TARGET_MAX,
  DAILY_INPUT_PROMPT_TITLE_TARGET_MIN,
} from "@shared/daily-input";

describe("buildDailyInputGenerationMessages", () => {
  it("asks for one knowledge per item and prompt length guidance", () => {
    const messages = buildDailyInputGenerationMessages({
      title: "生物",
      content: "細胞",
      neededCount: 2,
      existingTitles: ["既出"],
    });
    const system = messages.find((m) => m.role === "system")?.content ?? "";
    expect(system).toContain("1件につき1つの知識");
    expect(system).toContain(`${DAILY_INPUT_PROMPT_TITLE_TARGET_MIN}〜${DAILY_INPUT_PROMPT_TITLE_TARGET_MAX}`);
    expect(system).toContain(`${DAILY_INPUT_PROMPT_BODY_TARGET_MIN}〜${DAILY_INPUT_PROMPT_BODY_TARGET_MAX}`);
    expect(messages).toHaveLength(2);
  });
});

describe("parseDailyInputQueueMessage", () => {
  it("accepts dailyPrep only when true", () => {
    expect(
      parseDailyInputQueueMessage({
        topicId: "t",
        userId: "u",
        jstDate: "2026-01-01",
        dailyPrep: true,
      }),
    ).toEqual({
      topicId: "t",
      userId: "u",
      jstDate: "2026-01-01",
      dailyPrep: true,
    });
    expect(
      parseDailyInputQueueMessage({
        topicId: "t",
        userId: "u",
        jstDate: "2026-01-01",
        dailyPrep: false,
      }),
    ).toEqual({
      topicId: "t",
      userId: "u",
      jstDate: "2026-01-01",
    });
    expect(
      parseDailyInputQueueMessage({
        topicId: "t",
        userId: "u",
        jstDate: "2026-01-01",
        prepOnly: true,
      }),
    ).toBeNull();
    expect(
      parseDailyInputQueueMessage({
        topicId: "t",
        userId: "u",
        jstDate: "2026-01-01",
        dailyPrep: true,
        prepOnly: true,
      }),
    ).toEqual({
      topicId: "t",
      userId: "u",
      jstDate: "2026-01-01",
      dailyPrep: true,
      prepOnly: true,
    });
  });
});