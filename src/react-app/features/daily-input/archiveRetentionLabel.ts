const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

/** アーカイブから自動削除までの残日数ラベル。 */
export function archiveDeletionLabel(
  archivedAt: string | null,
  now: Date = new Date(),
): string {
  if (!archivedAt) {
    return "";
  }
  const expiresAt = new Date(archivedAt).getTime() + RETENTION_MS;
  const remainingMs = expiresAt - now.getTime();
  const dayMs = 24 * 60 * 60 * 1000;
  if (remainingMs <= 0) {
    return "まもなく削除";
  }
  if (remainingMs < dayMs) {
    return "削除まであと 1 日未満";
  }
  const days = Math.ceil(remainingMs / dayMs);
  return `削除まであと ${days} 日`;
}
