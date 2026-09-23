/**
 * URL ユーティリティ
 */

/**
 * https:// で始まる正しい URL かどうか
 *
 * ユーザー入力の URL をリンク化する前の判定に使う（javascript: 等のスキーム混入防止）。
 * product_requests.product_url の CHECK 制約（https:// 始まり）と同じ基準。
 */
export function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}
