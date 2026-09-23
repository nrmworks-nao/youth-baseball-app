/**
 * 出欠ステータス（event_attendances.status）の判定ヘルパー
 *
 * 現行アプリは「参加」を present で保存するが、DB には旧データの表記ゆれとして
 * attend / attending も混在している。参加判定はこのヘルパーに集約し、
 * 集計（getEventAttendanceSummary / getEventAttendanceCounts）・カレンダーの表示フィルタ・
 * 参加者一覧で同じ基準を使う。
 */

/** DB 上で「参加」を表す status 値 */
export const ATTENDING_DB_STATUSES: readonly string[] = ["present", "attend", "attending"];

/** status が「参加」かどうか */
export function isAttendingStatus(status: string | null | undefined): boolean {
  return status != null && ATTENDING_DB_STATUSES.includes(status);
}
