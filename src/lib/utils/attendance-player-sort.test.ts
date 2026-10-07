import { describe, expect, it } from "vitest";
import {
  compareAttendancePlayers,
  type SortableAttendancePlayer,
} from "./attendance-player-sort";

const p = (
  name: string,
  grade: number | null,
  hasResponse: boolean
): SortableAttendancePlayer => ({ name, grade, hasResponse });

const sortNames = (list: SortableAttendancePlayer[]) =>
  [...list].sort(compareAttendancePlayers).map((x) => x.name);

describe("compareAttendancePlayers", () => {
  it("回答ありの選手が先、未回答の選手が後（学年が低くても回答ありが先）", () => {
    expect(sortNames([p("あ", 6, false), p("い", 1, true)])).toEqual(["い", "あ"]);
  });

  it("回答ありの中は学年の降順 → 名前の昇順", () => {
    const list = [p("え", 4, true), p("う", 6, true), p("い", 4, true), p("お", 6, true)];
    expect(sortNames(list)).toEqual(["う", "お", "い", "え"]);
  });

  it("未回答の中も学年の降順 → 名前の昇順", () => {
    const list = [p("か", 2, false), p("く", 5, false), p("き", 2, false)];
    expect(sortNames(list)).toEqual(["く", "か", "き"]);
  });

  it("学年が未設定の選手は、回答あり・未回答それぞれの末尾", () => {
    const list = [p("あ", null, true), p("い", 1, true), p("う", null, false), p("え", 1, false)];
    expect(sortNames(list)).toEqual(["い", "あ", "え", "う"]);
  });

  it("全体の並び: 回答あり（学年 → 名前）→ 未回答（学年 → 名前）", () => {
    const list = [
      p("佐藤", 3, false),
      p("田中", 6, true),
      p("鈴木", 6, false),
      p("伊藤", 3, true),
      p("加藤", 6, true),
      p("高橋", 5, false),
    ];
    // 名前は localeCompare(…, "ja") の順（comparePlayersDefault と同じ）
    const answered = ["田中", "加藤"].sort((a, b) => a.localeCompare(b, "ja"));
    expect(sortNames(list)).toEqual([...answered, "伊藤", "鈴木", "高橋", "佐藤"]);
  });
});
