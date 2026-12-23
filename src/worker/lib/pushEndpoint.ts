/**
 * Web Push 購読 endpoint の許可ホスト。
 * ブラウザの Push Service 以外へ Worker が POST しないようにする。
 */

const EXACT_PUSH_HOSTS = new Set([
  "fcm.googleapis.com",
  "android.googleapis.com",
  "updates.push.services.mozilla.com",
  "web.push.apple.com",
]);

const SUFFIX_PUSH_HOSTS = [".push.apple.com", ".notify.windows.com"];

export function isAllowedPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }

  if (url.protocol !== "https:") {
    return false;
  }

  const host = url.hostname.toLowerCase();
  if (EXACT_PUSH_HOSTS.has(host)) {
    return true;
  }

  return SUFFIX_PUSH_HOSTS.some((suffix) => host.endsWith(suffix));
}
