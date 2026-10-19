/**
 * 仮予定の一括登録（/calendar/tentative/new）の日付選択と登録内容の組み立て
 *
 * 日付は JST の暦日として扱う（年・月〔0 始まり〕・日の組。Date はローカルの暦計算にだけ使う）。
 */

import { buildJstTimestamp, formatDateInput } from "./datetime";
import type { TentativeEventSlot } from "@/lib/supabase/queries/events";

/** 月の日数 */
export function getDaysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

/** その日の曜日（0 = 日曜） */
export function getWeekday(
  year: number,
  monthIndex: number,
  day: number
): number {
  return new Date(year, monthIndex, day).getDay();
}

/**
 * 曜日の一括選択: その曜日の選べる日がすべて選択済みなら外し、そうでなければすべて選ぶ。
 * 選べない日（登録済み・過去）は selectable に含めないこと。
 */
export function toggleWeekdayDays(
  selected: ReadonlySet<number>,
  weekdayDays: readonly number[],
  selectable: ReadonlySet<number>
): Set<number> {
  const targets = weekdayDays.filter((d) => selectable.has(d));
  const next = new Set(selected);
  const allSelected =
    targets.length > 0 && targets.every((d) => selected.has(d));
  for (const d of targets) {
    if (allSelected) next.delete(d);
    else next.add(d);
  }
  return next;
}

/**
 * 選んだ日ごとの日時を作る（日付の昇順）
 *
 * - 開始時刻なし: 終日（00:00 JST、終了も同じ値。通常の予定の終日と同じ保存形式）
 * - 開始時刻あり・終了時刻なし: 終了「未定」（end_at = null）
 */
export function buildTentativeSlots(input: {
  year: number;
  monthIndex: number;
  days: Iterable<number>;
  startTime: string;
  endTime: string;
}): TentativeEventSlot[] {
  const { year, monthIndex, startTime, endTime } = input;
  const allDay = !startTime;
  return [...input.days]
    .sort((a, b) => a - b)
    .map((day) => {
      const date = formatDateInput(year, monthIndex, day);
      if (allDay) {
        const at = buildJstTimestamp(date, "00:00");
        return { start_at: at, end_at: at, is_all_day: true };
      }
      return {
        start_at: buildJstTimestamp(date, startTime),
        end_at: endTime ? buildJstTimestamp(date, endTime) : null,
        is_all_day: false,
      };
    });
}
