import { describe, expect, it } from "vitest";
import {
  CreateTopicFormSchema,
  UpdateTopicFormSchema,
} from "../../src/react-app/features/daily-input/topicFormSchema";

describe("CreateTopicFormSchema", () => {
  it("trims and accepts grapheme-limited title and content", () => {
    const parsed = CreateTopicFormSchema.safeParse({
      title: "  英語  ",
      content: "  今日の単語  ",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual({ title: "英語", content: "今日の単語" });
    }
  });

  it("rejects empty or over-limit grapheme counts", () => {
    expect(
      CreateTopicFormSchema.safeParse({ title: "   ", content: "本文" })
        .success,
    ).toBe(false);
    expect(
      CreateTopicFormSchema.safeParse({
        title: "あ".repeat(41),
        content: "本文",
      }).success,
    ).toBe(false);
  });
});

describe("UpdateTopicFormSchema", () => {
  it("accepts a full title and content update", () => {
    const parsed = UpdateTopicFormSchema.safeParse({
      title: "数学",
      content: "微分の要点",
    });
    expect(parsed.success).toBe(true);
  });
});
