import { describe, expect, it } from "vitest";
import { countGraphemeClusters } from "@shared/grapheme";

describe("countGraphemeClusters", () => {
  it("returns 0 for an empty string", () => {
    expect(countGraphemeClusters("")).toBe(0);
  });

  it("counts ASCII characters one by one", () => {
    expect(countGraphemeClusters("tips")).toBe(4);
  });

  it("counts Japanese characters as grapheme clusters", () => {
    expect(countGraphemeClusters("今日の学習")).toBe(5);
  });

  it("counts a ZWJ emoji sequence as one cluster", () => {
    expect(countGraphemeClusters("👨‍👩‍👧‍👦")).toBe(1);
    expect("👨‍👩‍👧‍👦".length).toBeGreaterThan(1);
  });

  it("counts a combining dakuten as one cluster", () => {
    expect(countGraphemeClusters("か\u3099")).toBe(1);
  });
});
