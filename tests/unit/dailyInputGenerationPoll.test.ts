import { describe, expect, it } from "vitest";
import {
  dailyInputGenerationPollIntervalMs,
  shouldEndDailyInputGenerationWait,
} from "../../src/react-app/features/daily-input/generationPoll";

const baseTopic = {
  lockedToday: false,
  canRetry: false,
  updatedAt: "2026-01-01T00:00:00.000Z",
  currentCount: 0,
};

describe("dailyInputGenerationPollIntervalMs", () => {
  it("returns false when not waiting", () => {
    expect(dailyInputGenerationPollIntervalMs(false)).toBe(false);
  });

  it("returns 2000 when waiting", () => {
    expect(dailyInputGenerationPollIntervalMs(true)).toBe(2000);
  });
});

describe("shouldEndDailyInputGenerationWait", () => {
  it("does not end when not waiting", () => {
    expect(
      shouldEndDailyInputGenerationWait(baseTopic, {
        waiting: false,
        awaitingRetryOutcome: false,
        baseline: null,
      }),
    ).toBe(false);
  });

  it("ends when locked today", () => {
    expect(
      shouldEndDailyInputGenerationWait(
        { ...baseTopic, lockedToday: true },
        {
          waiting: true,
          awaitingRetryOutcome: false,
          baseline: null,
        },
      ),
    ).toBe(true);
  });

  it("ends after create when generation fails before retry outcome", () => {
    expect(
      shouldEndDailyInputGenerationWait(
        { ...baseTopic, canRetry: true },
        {
          waiting: true,
          awaitingRetryOutcome: false,
          baseline: null,
        },
      ),
    ).toBe(true);
  });

  it("keeps waiting after retry while canRetry stays true and topic is unchanged", () => {
    expect(
      shouldEndDailyInputGenerationWait(
        { ...baseTopic, canRetry: true },
        {
          waiting: true,
          awaitingRetryOutcome: true,
          baseline: {
            updatedAt: baseTopic.updatedAt,
            currentCount: baseTopic.currentCount,
          },
        },
      ),
    ).toBe(false);
  });

  it("ends after retry when topic changes without lock", () => {
    expect(
      shouldEndDailyInputGenerationWait(
        {
          ...baseTopic,
          canRetry: true,
          currentCount: 3,
          updatedAt: "2026-01-01T01:00:00.000Z",
        },
        {
          waiting: true,
          awaitingRetryOutcome: true,
          baseline: {
            updatedAt: baseTopic.updatedAt,
            currentCount: 0,
          },
        },
      ),
    ).toBe(true);
  });
});