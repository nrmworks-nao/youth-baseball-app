import { describe, expect, it } from "vitest";
import { summarizeCalendarAttendance, type CalendarAttendanceRow } from "./calendar-attendance";

const row = (
  event_id: string,
  player_id: string | null,
  user_id: string | null,
  status = "present"
): CalendarAttendanceRow => ({ event_id, player_id, user_id, status });

describe("summarizeCalendarAttendance", () => {
  it("イベントごとの参加人数を数える（同じ選手の行は 1 人。選手以外は回答行数）", () => {
    const { counts } = summarizeCalendarAttendance(
      [
        row("e1", "p1", "mom"),
        row("e1", "p1", "dad"),
        row("e1", "p2", "mom2"),
        row("e1", null, "coach"),
        row("e1", null, "dad"),
        row("e2", "p1", "mom"),
      ],
      "me",
      []
    );
    expect(counts).toEqual({ e1: { players: 2, parents: 2 }, e2: { players: 1, parents: 0 } });
  });

  it("自分の参加は自分自身の行（player_id なし）だけ。子供の代理で回答した行は含めない", () => {
    const { myEventIds } = summarizeCalendarAttendance(
      [row("e1", null, "me"), row("e2", "p1", "me"), row("e3", null, "other")],
      "me",
      []
    );
    expect([...myEventIds]).toEqual(["e1"]);
  });

  it("子供の参加は自分の子供（選手）の行。回答したのが誰でもよい", () => {
    const { childrenEventIds } = summarizeCalendarAttendance(
      [row("e1", "p1", "dad"), row("e2", "p2", "me"), row("e3", "p9", "me")],
      "me",
      ["p1", "p2"]
    );
    expect([...childrenEventIds].sort()).toEqual(["e1", "e2"]);
  });

  it("「参加」以外の行（欠席・未定）は数えない。旧表記 attend / attending は参加として数える", () => {
    const result = summarizeCalendarAttendance(
      [
        row("e1", "p1", "mom", "absent"),
        row("e1", null, "me", "undecided"),
        row("e2", "p1", "mom", "attend"),
        row("e2", null, "me", "attending"),
      ],
      "me",
      ["p1"]
    );
    expect(result.counts).toEqual({ e2: { players: 1, parents: 1 } });
    expect([...result.myEventIds]).toEqual(["e2"]);
    expect([...result.childrenEventIds]).toEqual(["e2"]);
  });
});
