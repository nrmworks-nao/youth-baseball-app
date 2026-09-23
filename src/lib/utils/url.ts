/**
 * URL ユーティリティ
 */

/** https URL の接頭辞（DB の CHECK 制約と同じく小文字のみ許可） */
const HTTPS_PREFIX = "https://";

/**
 * https:// で始まる正しい URL かどうか
 *
 * ユーザー入力の URL をリンク化する前の判定と、送信前の入力チェックに使う
 * （javascript: 等のスキーム混入防止）。
 * product_requests.product_url の CHECK 制約（LIKE 'https://%'。大文字小文字を区別する）と
 * 同じ基準にするため、new URL の正規化（"HTTPS://" → "https:"）に頼らず
 * 先に小文字の接頭辞を判定し、そのうえで URL として解釈できるかを確認する。
 */
export function isHttpsUrl(value: string): boolean {
  if (!value.startsWith(HTTPS_PREFIX)) return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}
