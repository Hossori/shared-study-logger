import { describe, expect, it } from "vitest";
import {
  DEFAULT_NOTIFICATION_CLICK_PATH,
  normalizePushPayload,
  resolveNotificationClickPath,
} from "@shared/web-push";

describe("normalizePushPayload", () => {
  const defaultTitle = "学習記録シェア";

  it("uses default title when raw is not an object", () => {
    expect(normalizePushPayload(null, defaultTitle)).toEqual({
      title: defaultTitle,
    });
    expect(normalizePushPayload("x", defaultTitle)).toEqual({
      title: defaultTitle,
    });
  });

  it("keeps non-empty string title and optional body/data", () => {
    expect(
      normalizePushPayload(
        { title: " 通知 ", body: "本文", data: { recordId: "1" } },
        defaultTitle,
      ),
    ).toEqual({
      title: " 通知 ",
      body: "本文",
      data: { recordId: "1" },
    });
  });

  it("falls back to default title when title is empty or not a string", () => {
    expect(normalizePushPayload({ title: "" }, defaultTitle)).toEqual({
      title: defaultTitle,
    });
    expect(normalizePushPayload({ title: 1 }, defaultTitle)).toEqual({
      title: defaultTitle,
    });
  });

  it("ignores non-string body and non-plain-object data", () => {
    expect(
      normalizePushPayload(
        { title: "t", body: 1, data: ["x"] },
        defaultTitle,
      ),
    ).toEqual({ title: "t" });
  });
});

describe("resolveNotificationClickPath", () => {
  const origin = "https://study.example";

  it("defaults study notifications without data.url to /", () => {
    expect(resolveNotificationClickPath(undefined, origin)).toBe(
      DEFAULT_NOTIFICATION_CLICK_PATH,
    );
    expect(
      resolveNotificationClickPath({ recordId: "rec-1" }, origin),
    ).toBe("/");
  });

  it("accepts a same-origin path and same-origin absolute URL", () => {
    expect(
      resolveNotificationClickPath(
        { url: "/daily-input/topics/abc" },
        origin,
      ),
    ).toBe("/daily-input/topics/abc");
    expect(
      resolveNotificationClickPath(
        { url: "https://study.example/daily-input/archive?x=1#top" },
        origin,
      ),
    ).toBe("/daily-input/archive?x=1#top");
  });

  it("rejects cross-origin, protocol-relative, and unsafe URLs", () => {
    expect(
      resolveNotificationClickPath({ url: "https://evil.example/tips" }, origin),
    ).toBe("/");
    expect(resolveNotificationClickPath({ url: "//evil.example" }, origin)).toBe(
      "/",
    );
    expect(
      resolveNotificationClickPath({ url: "javascript:alert(1)" }, origin),
    ).toBe("/");
    expect(resolveNotificationClickPath({ url: "tips" }, origin)).toBe("/");
  });
});
