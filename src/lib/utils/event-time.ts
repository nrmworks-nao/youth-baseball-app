/**
 * 予定の時間帯（開始〜終了）の表示と入力チェック
 *
 * 終了時間は「未定」を選べる（events.end_at = NULL）。表示は「09:00〜未定」とする。
 * 終日・練習なしの表示（日付のみ・「終日」）は呼び出し側で扱い、本関数には渡さない。
 */

import { formatJstTime, getJstParts } from "./datetime";

/** 終了時間が未定のときの表示 */
export const END_TIME_UNDECIDED_LABEL = "未定";

/** 終了が開始より前のときのエラーメッセージ */
export const END_BEFORE_START_MESSAGE = "終了時間は開始時間より後にしてください";

/**
 * 時間帯を "HH:MM〜HH:MM" 形式にする（JST）
 *
 * - 終了が未定（null / undefined）: "09:00〜未定"
 * - 終了が開始と別の日（JST）: "09:00〜9/2 12:00"（フォームからは作れないが、既存データの保険）
 */
export function formatEventTimeRange(
  startAt: string,
  endAt: string | null | undefined
): string {
  const start = formatJstTime(startAt);
  if (!endAt) return `${start}〜${END_TIME_UNDECIDED_LABEL}`;
  const s = getJstParts(startAt);
  const e = getJstParts(endAt);
  const sameDay = s.year === e.year && s.month === e.month && s.day === e.day;
  const end = sameDay ? formatJstTime(endAt) : `${e.month}/${e.day} ${formatJstTime(endAt)}`;
  return `${start}〜${end}`;
}

/**
 * 終了時刻が開始時刻より前か（同じ日の "HH:MM" どうしを比較する）
 *
 * 同時刻は許可する（終日・練習なしは開始と同じ時刻を終了に入れて保存しており、
 * これまでも同時刻の予定を保存できたため）。
 */
export function isEndTimeBeforeStart(startTime: string, endTime: string): boolean {
  return endTime < startTime;
}
