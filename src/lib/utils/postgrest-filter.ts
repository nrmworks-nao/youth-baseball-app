/**
 * PostgREST のフィルタに利用者の入力を渡すためのエスケープ
 *
 * - LIKE / ILIKE のパターンでは % _ \ が特殊文字なので、文字そのものとして探すにはバックスラッシュで
 *   エスケープする（PostgreSQL の LIKE の既定のエスケープ文字は \）
 * - PostgREST は like / ilike の値に含まれる * を常に % に置き換える（エスケープできない）。
 *   そのため入力の * は任意の1文字（_）に置き換え、「*」を含む名前も見つかるようにする
 *   （* の位置に別の1文字がある名前も一致するが、検索結果が増えるだけで漏れはしない）
 * - or() に渡すフィルタ文字列では , . ( ) : " などが区切りとして解釈されるため、値をダブルクォートで囲み、
 *   中の " と \ をバックスラッシュでエスケープする（フィルタ文字列へのインジェクション対策）
 */

/** LIKE / ILIKE のパターン中で入力を文字そのものとして扱うようにエスケープする */
export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`).replace(/\*/g, "_");
}

/** 部分一致のパターン（%入力%） */
export function toContainsPattern(value: string): string {
  return `%${escapeLikePattern(value)}%`;
}

/** 前方一致のパターン（入力%） */
export function toPrefixPattern(value: string): string {
  return `${escapeLikePattern(value)}%`;
}

/** or() などのフィルタ文字列に埋め込む値をダブルクォートで囲む */
export function quoteFilterValue(value: string): string {
  return `"${value.replace(/["\\]/g, (c) => `\\${c}`)}"`;
}
