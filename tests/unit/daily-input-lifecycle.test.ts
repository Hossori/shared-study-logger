import { describe, expect, it } from "vitest";
import {
  canMarkDailyInputRead,
  canSaveDailyInput,
  canUnsaveDailyInput,
  isDailyInputTopicRetryAllowed,
  isTopicDetailInput,
} from "@shared/daily-input-lifecycle";

describe("daily-input lifecycle", () => {
  it("classifies topic detail visibility", () => {
    expect(isTopicDetailInput("unread", true)).toBe(true);
    expect(isTopicDetailInput("read", true)).toBe(true);
    expect(isTopicDetailInput("saved", true)).toBe(true);
    expect(isTopicDetailInput("saved", false)).toBe(false);
    expect(isTopicDetailInput("archived", false)).toBe(false);
  });

  it("allows mark read only from unread", () => {
    expect(canMarkDailyInputRead("unread")).toBe(true);
    expect(canMarkDailyInputRead("read")).toBe(false);
  });

  it("allows save from unread, read, archived", () => {
    expect(canSaveDailyInput("archived")).toBe(true);
    expect(canSaveDailyInput("saved")).toBe(false);
  });

  it("allows unsave only from saved", () => {
    expect(canUnsaveDailyInput("saved")).toBe(true);
    expect(canUnsaveDailyInput("archived")).toBe(false);
  });

  it("allows retry only when enabled and generation_needs_retry", () => {
    expect(
      isDailyInputTopicRetryAllowed({
        enabled: true,
        generationNeedsRetry: true,
      }),
    ).toBe(true);
    expect(
      isDailyInputTopicRetryAllowed({
        enabled: true,
        generationNeedsRetry: false,
      }),
    ).toBe(false);
  });
});