import { describe, expect, it } from "vitest";
import {
  compareAttendancePlayers,
  type AttendancePlayerStatus,
  type SortableAttendancePlayer,
} from "./attendance-player-sort";

const p = (
  name: string,
  grade: number | null,
  status: AttendancePlayerStatus
): SortableAttendancePlayer => ({ name, grade, status });

const sortNames = (list: SortableAttendancePlayer[]) =>
  [...list].sort(compareAttendancePlayers).map((x) => x.name);

describe("compareAttendancePlayers", () => {
  it("グループ順は 参加 → 欠席 → 未定 → 未回答（学年が低くてもグループ順が優先）", () => {
    const list = [
      p("あ", 6, "no_response"),
      p("い", 6, "undecided"),
      p("う", 6, "absent"),
      p("え", 1, "attending"),
    ];
    expect(sortNames(list)).toEqual(["え", "う", "い", "あ"]);
  });

  it("参加の中は学年の降順 → 名前の昇順", () => {
    const list = [
      p("え", 4, "attending"),
      p("う", 6, "attending"),
      p("い", 4, "attending"),
      p("お", 6, "attending"),
    ];
    expect(sortNames(list)).toEqual(["う", "お", "い", "え"]);
  });

  it("欠席の中は学年の降順 → 名前の昇順", () => {
    const list = [p("さ", 3, "absent"), p("し", 5, "absent"), p("こ", 3, "absent")];
    expect(sortNames(list)).toEqual(["し", "こ", "さ"]);
  });

  it("未定の中は学年の降順 → 名前の昇順", () => {
    const list = [p("た", 1, "undecided"), p("ち", 2, "undecided"), p("そ", 1, "undecided")];
    expect(sortNames(list)).toEqual(["ち", "そ", "た"]);
  });

  it("未回答の中も学年の降順 → 名前の昇順", () => {
    const list = [p("か", 2, "no_response"), p("く", 5, "no_response"), p("き", 2, "no_response")];
    expect(sortNames(list)).toEqual(["く", "か", "き"]);
  });

  it("学年が未設定の選手は、各グループの末尾", () => {
    const list = [
      p("あ", null, "attending"),
      p("い", 1, "attending"),
      p("う", null, "absent"),
      p("え", 1, "absent"),
      p("お", null, "undecided"),
      p("か", 1, "undecided"),
      p("き", null, "no_response"),
      p("く", 1, "no_response"),
    ];
    expect(sortNames(list)).toEqual(["い", "あ", "え", "う", "か", "お", "く", "き"]);
  });

  it("全体の並び: 参加 → 欠席 → 未定 → 未回答（各グループ内は学年 → 名前）", () => {
    const list = [
      p("佐藤", 3, "no_response"),
      p("田中", 6, "attending"),
      p("鈴木", 6, "undecided"),
      p("伊藤", 3, "attending"),
      p("加藤", 6, "attending"),
      p("高橋", 5, "absent"),
      p("渡辺", 4, "undecided"),
      p("山本", 6, "absent"),
      p("中村", 5, "no_response"),
    ];
    // 名前は localeCompare(…, "ja") の順（comparePlayersDefault と同じ）
    const attending6 = ["田中", "加藤"].sort((a, b) => a.localeCompare(b, "ja"));
    expect(sortNames(list)).toEqual([
      ...attending6,
      "伊藤",
      "山本",
      "高橋",
      "鈴木",
      "渡辺",
      "中村",
      "佐藤",
    ]);
  });
});
