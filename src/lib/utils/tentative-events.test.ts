import { describe, expect, it } from "vitest";
import {
  buildTentativeSlots,
  getDaysInMonth,
  getWeekday,
  toggleWeekdayDays,
} from "./tentative-events";

describe("getDaysInMonth / getWeekday", () => {
  it("月の日数と曜日を返す", () => {
    expect(getDaysInMonth(2026, 10)).toBe(30);
    expect(getDaysInMonth(2028, 1)).toBe(29);
    // 2026-11-01 は日曜
    expect(getWeekday(2026, 10, 1)).toBe(0);
    expect(getWeekday(2026, 10, 7)).toBe(6);
  });
});

describe("toggleWeekdayDays", () => {
  const saturdays = [7, 14, 21, 28];

  it("選べる日がすべて選ばれていなければ、選べる日だけをすべて選ぶ", () => {
    const next = toggleWeekdayDays(
      new Set([7, 3]),
      saturdays,
      new Set([7, 21, 28, 3])
    );
    expect([...next].sort((a, b) => a - b)).toEqual([3, 7, 21, 28]);
  });

  it("選べる日がすべて選ばれていれば、その曜日の日だけを外す", () => {
    const next = toggleWeekdayDays(
      new Set([3, 7, 21, 28]),
      saturdays,
      new Set([7, 21, 28, 3])
    );
    expect([...next]).toEqual([3]);
  });

  it("選べる日がなければ何も変えない", () => {
    const next = toggleWeekdayDays(new Set([3]), saturdays, new Set([3]));
    expect([...next]).toEqual([3]);
  });
});

describe("buildTentativeSlots", () => {
  it("開始時刻がなければ終日（00:00 JST）で、日付の昇順に作る", () => {
    expect(
      buildTentativeSlots({
        year: 2026,
        monthIndex: 10,
        days: [8, 1],
        startTime: "",
        endTime: "",
      })
    ).toEqual([
      {
        start_at: "2026-11-01T00:00:00+09:00",
        end_at: "2026-11-01T00:00:00+09:00",
        is_all_day: true,
      },
      {
        start_at: "2026-11-08T00:00:00+09:00",
        end_at: "2026-11-08T00:00:00+09:00",
        is_all_day: true,
      },
    ]);
  });

  it("開始時刻だけなら終了は未定（null）、両方あれば時間帯", () => {
    expect(
      buildTentativeSlots({
        year: 2026,
        monthIndex: 10,
        days: [1],
        startTime: "09:00",
        endTime: "",
      })
    ).toEqual([
      {
        start_at: "2026-11-01T09:00:00+09:00",
        end_at: null,
        is_all_day: false,
      },
    ]);
    expect(
      buildTentativeSlots({
        year: 2026,
        monthIndex: 10,
        days: [1],
        startTime: "09:00",
        endTime: "12:00",
      })
    ).toEqual([
      {
        start_at: "2026-11-01T09:00:00+09:00",
        end_at: "2026-11-01T12:00:00+09:00",
        is_all_day: false,
      },
    ]);
  });
});
