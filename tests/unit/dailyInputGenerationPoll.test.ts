import { describe, expect, it } from "vitest";
import {
  dailyInputGenerationPollIntervalMs,
  shouldEndDailyInputGenerationWait,
} from "../../src/react-app/features/daily-input/generationPoll";

const baseTopic = {
  lockedToday: false,
  generationInProgress: true,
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
        { ...baseTopic, lockedToday: true, generationInProgress: false },
        {
          waiting: true,
          awaitingRetryOutcome: false,
          baseline: null,
        },
      ),
    ).toBe(true);
  });

  it("keeps waiting while generation is in progress", () => {
    expect(
      shouldEndDailyInputGenerationWait(baseTopic, {
        waiting: true,
        awaitingRetryOutcome: false,
        baseline: null,
      }),
    ).toBe(false);
  });

  it("ends after create when generation finishes", () => {
    expect(
      shouldEndDailyInputGenerationWait(
        { ...baseTopic, generationInProgress: false },
        {
          waiting: true,
          awaitingRetryOutcome: false,
          baseline: null,
        },
      ),
    ).toBe(true);
  });

  it("keeps waiting after retry while generation runs", () => {
    expect(
      shouldEndDailyInputGenerationWait(baseTopic, {
        waiting: true,
        awaitingRetryOutcome: true,
        baseline: {
          updatedAt: baseTopic.updatedAt,
          currentCount: baseTopic.currentCount,
        },
      }),
    ).toBe(false);
  });

  it("ends after retry when generation finishes and topic changes", () => {
    expect(
      shouldEndDailyInputGenerationWait(
        {
          ...baseTopic,
          generationInProgress: false,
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