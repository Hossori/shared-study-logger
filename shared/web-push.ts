/**
 * Web Push 向けの共有ユーティリティ（フロントと Service Worker の両方から import 可能）。
 */

/** base64url 文字列を VAPID 公開鍵として `applicationServerKey` に渡せる `Uint8Array` に変換する。 */
export function urlBase64ToUint8Array(
  base64Url: string,
): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export interface NormalizedPushPayload {
  title: string;
  body?: string;
  data?: Record<string, unknown>;
}

/** 学習記録通知など、`data.url` が無いときの遷移先。 */
export const DEFAULT_NOTIFICATION_CLICK_PATH = "/";

/**
 * 通知の `data.url` を同一オリジンの path に解決する。
 * 相対 path と同一オリジン絶対 URL だけを許し、それ以外は `/` に落とす。
 */
export function resolveNotificationClickPath(
  data: unknown,
  origin: string,
): string {
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return DEFAULT_NOTIFICATION_CLICK_PATH;
  }

  const rawUrl = (data as { url?: unknown }).url;
  if (typeof rawUrl !== "string") {
    return DEFAULT_NOTIFICATION_CLICK_PATH;
  }

  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    return DEFAULT_NOTIFICATION_CLICK_PATH;
  }

  const isPath = trimmed.startsWith("/") && !trimmed.startsWith("//");
  const isAbsoluteHttp = /^https?:\/\//i.test(trimmed);
  if (!isPath && !isAbsoluteHttp) {
    return DEFAULT_NOTIFICATION_CLICK_PATH;
  }

  try {
    const resolved = new URL(trimmed, origin);
    if (resolved.origin !== origin) {
      return DEFAULT_NOTIFICATION_CLICK_PATH;
    }
    if (resolved.protocol !== "http:" && resolved.protocol !== "https:") {
      return DEFAULT_NOTIFICATION_CLICK_PATH;
    }

    const path = `${resolved.pathname}${resolved.search}${resolved.hash}`;
    if (!path.startsWith("/") || path.startsWith("//")) {
      return DEFAULT_NOTIFICATION_CLICK_PATH;
    }
    return path;
  } catch {
    return DEFAULT_NOTIFICATION_CLICK_PATH;
  }
}

/** Push イベントの JSON ペイロードを通知表示用に正規化する。 */
export function normalizePushPayload(
  raw: unknown,
  defaultTitle: string,
): NormalizedPushPayload {
  if (typeof raw !== "object" || raw === null) {
    return { title: defaultTitle };
  }

  const record = raw as Record<string, unknown>;
  const title =
    typeof record.title === "string" && record.title.length > 0
      ? record.title
      : defaultTitle;

  const payload: NormalizedPushPayload = { title };

  if (typeof record.body === "string") {
    payload.body = record.body;
  }

  if (
    typeof record.data === "object" &&
    record.data !== null &&
    !Array.isArray(record.data)
  ) {
    payload.data = record.data as Record<string, unknown>;
  }

  return payload;
}
