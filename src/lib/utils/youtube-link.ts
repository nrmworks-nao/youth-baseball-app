/**
 * YouTube のリンク判定と、Android で YouTube アプリを開くための intent URL
 */

/** YouTube として扱うホスト（WHATWG URL で正規化した hostname） */
const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
]);

const YOUTUBE_ANDROID_PACKAGE = "com.google.android.youtube";

/**
 * YouTube の URL か。
 * http: / https: のみ。ポート・ユーザー情報付きは「youtube.com@example.com」のような
 * なりすましを避けるため対象外にする
 */
export function isYouTubeUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
      return false;
    if (parsed.port || parsed.username || parsed.password) return false;
    return YOUTUBE_HOSTS.has(parsed.hostname);
  } catch {
    return false;
  }
}

/**
 * Android で YouTube アプリを開く intent URL。
 * アプリ未インストール時は browser_fallback_url（元の URL）がブラウザで開く。
 * URL として解釈できないときは元の URL をそのまま返す
 */
export function buildAndroidYouTubeIntentUrl(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  return (
    `intent://${parsed.host}${parsed.pathname}${parsed.search}` +
    `#Intent;scheme=https;package=${YOUTUBE_ANDROID_PACKAGE};` +
    `S.browser_fallback_url=${encodeURIComponent(url)};end`
  );
}

/** LINE アプリ内ブラウザから外部ブラウザで開かせるクエリ */
const OPEN_EXTERNAL_BROWSER_PARAM = "openExternalBrowser";

/**
 * LINE アプリ内ブラウザで開いたとき外部ブラウザで開くよう、openExternalBrowser=1 を付けた URL。
 * 既存のクエリ・ハッシュは保持し、すでに付いていれば重複させない。
 * URL として解釈できないときは元の URL をそのまま返す
 */
export function withOpenExternalBrowser(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (parsed.searchParams.has(OPEN_EXTERNAL_BROWSER_PARAM)) return url;
  parsed.searchParams.append(OPEN_EXTERNAL_BROWSER_PARAM, "1");
  return parsed.toString();
}
