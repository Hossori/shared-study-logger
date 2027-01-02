import { describe, expect, it } from "vitest";
import { archiveDeletionLabel } from "../../src/react-app/features/daily-input/archiveRetentionLabel";

describe("archiveDeletionLabel", () => {
  it("shows remaining whole days until deletion", () => {
    const now = new Date("2026-01-01T00:00:00.000Z");
    const archivedAt = new Date("2025-12-28T00:00:00.000Z").toISOString();
    expect(archiveDeletionLabel(archivedAt, now)).toBe("削除まであと 3 日");
  });

  it("shows soon label for sub-day remaining and expired", () => {
    const archivedAt = new Date("2026-01-02T00:00:00.000Z").toISOString();
    const now = new Date("2026-01-08T23:00:00.000Z");
    expect(archiveDeletionLabel(archivedAt, now)).toBe("まもなく削除");

    const expired = new Date("2025-12-20T00:00:00.000Z").toISOString();
    expect(archiveDeletionLabel(expired, now)).toBe("まもなく削除");
  });
});