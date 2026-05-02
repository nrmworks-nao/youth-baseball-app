/**
 * 野球統計ユーティリティ関数
 */

/**
 * innings_pitched（小数表現）を人間が読める形式に変換する
 * 例: 6 → "6", 6.333... → "6⅓", 6.666... → "6⅔"
 */
export function formatInningsPitched(inningsPitched: number): string {
  const full = Math.floor(inningsPitched);
  const frac = inningsPitched - full;
  if (frac === 0) return `${full}`;
  if (frac < 0.4) return `${full}⅓`;
  return `${full}⅔`;
}
