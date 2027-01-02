import { describe, expect, it } from "vitest";
import {
  remainingGraphemes,
  remainingGraphemesLabel,
} from "../../src/react-app/features/daily-input/remainingGraphemes";

describe("remainingGraphemes", () => {
  it("counts grapheme clusters rather than UTF-16 length", () => {
    expect(remainingGraphemes("あいう", 40)).toBe(37);
    expect(remainingGraphemes("👨‍👩‍👧‍👦", 40)).toBe(39);
  });

  it("labels remaining and overflow", () => {
    expect(remainingGraphemesLabel("題名", 40)).toBe("残り 38 文字");
    expect(remainingGraphemesLabel("あ".repeat(41), 40)).toBe("1 文字超過");
  });
});
