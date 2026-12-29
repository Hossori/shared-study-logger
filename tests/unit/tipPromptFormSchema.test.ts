import { describe, expect, it } from "vitest";
import {
  CreateTipPromptFormSchema,
  UpdateTipPromptFormSchema,
} from "../../src/react-app/features/tips/tipPromptFormSchema";

describe("CreateTipPromptFormSchema", () => {
  it("trims and accepts grapheme-limited title and prompt", () => {
    const parsed = CreateTipPromptFormSchema.safeParse({
      title: "  英語  ",
      prompt: "  今日の単語  ",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual({ title: "英語", prompt: "今日の単語" });
    }
  });

  it("rejects empty or over-limit grapheme counts", () => {
    expect(
      CreateTipPromptFormSchema.safeParse({ title: "   ", prompt: "本文" })
        .success,
    ).toBe(false);
    expect(
      CreateTipPromptFormSchema.safeParse({
        title: "あ".repeat(41),
        prompt: "本文",
      }).success,
    ).toBe(false);
  });
});

describe("UpdateTipPromptFormSchema", () => {
  it("accepts a full title and prompt update", () => {
    const parsed = UpdateTipPromptFormSchema.safeParse({
      title: "数学",
      prompt: "微分の要点",
    });
    expect(parsed.success).toBe(true);
  });
});
