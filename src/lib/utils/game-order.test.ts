import { describe, expect, it } from "vitest";
import {
  byGameDateTimeDesc,
  compareGamesByDateTimeDesc,
  compareStringAsc,
  compareStringDesc,
  type GameDateTime,
} from "./game-order";

interface TestGame extends GameDateTime {
  id: string;
  created_at: string;
}

function game(
  id: string,
  game_date: string,
  start_time: string | null | undefined,
  created_at = "2026-01-01T00:00:00+00:00"
): TestGame {
  return { id, game_date, start_time, created_at };
}

const ids = (games: TestGame[]) => games.map((g) => g.id);

describe("compareStringAsc / compareStringDesc", () => {
  it("昇順・降順で比較し、同じ値は 0 を返す", () => {
    expect(compareStringAsc("a", "b")).toBeLessThan(0);
    expect(compareStringAsc("b", "a")).toBeGreaterThan(0);
    expect(compareStringAsc("a", "a")).toBe(0);
    expect(compareStringDesc("a", "b")).toBeGreaterThan(0);
    expect(compareStringDesc("b", "a")).toBeLessThan(0);
    expect(compareStringDesc("a", "a")).toBe(0);
  });
});

describe("compareGamesByDateTimeDesc", () => {
  it("試合日の新しい順に並べる（開始時間より試合日を優先する）", () => {
    const games = [
      game("old-late", "2026-09-01", "18:00:00"),
      game("new-early", "2026-09-02", "08:00:00"),
      game("mid", "2026-09-01", "09:00:00"),
    ];
    expect(ids([...games].sort((a, b) => compareGamesByDateTimeDesc(a, b)))).toEqual([
      "new-early",
      "old-late",
      "mid",
    ]);
  });

  it("同じ日は開始時間の遅い順、開始時間が空の試合はその日の一番下にする", () => {
    const games = [
      game("none", "2026-09-01", null),
      game("morning", "2026-09-01", "09:00:00"),
      game("undefined", "2026-09-01", undefined),
      game("afternoon", "2026-09-01", "13:30:00"),
      game("empty", "2026-09-01", ""),
      game("prev-day-none", "2026-08-31", null),
    ];
    const sorted = [...games].sort((a, b) => compareGamesByDateTimeDesc(a, b));
    expect(ids(sorted).slice(0, 2)).toEqual(["afternoon", "morning"]);
    // 空の 3 試合（null / undefined / 空文字）は同日の末尾、前日の試合より前
    expect(new Set(ids(sorted).slice(2, 5))).toEqual(new Set(["none", "undefined", "empty"]));
    expect(sorted[5].id).toBe("prev-day-none");
  });

  it("日時が同じならタイブレークで並びを固定する", () => {
    const byCreatedAtDesc = (a: TestGame, b: TestGame) =>
      compareStringDesc(a.created_at, b.created_at);
    const games = [
      game("first", "2026-09-01", "10:00:00", "2026-08-01T00:00:00+00:00"),
      game("second", "2026-09-01", "10:00:00", "2026-08-02T00:00:00+00:00"),
      game("none-first", "2026-09-01", null, "2026-08-01T00:00:00+00:00"),
      game("none-second", "2026-09-01", null, "2026-08-02T00:00:00+00:00"),
    ];
    expect(
      ids([...games].sort((a, b) => compareGamesByDateTimeDesc(a, b, byCreatedAtDesc)))
    ).toEqual(["second", "first", "none-second", "none-first"]);
  });

  it("タイブレークを省略すると日時が同じ試合は 0 を返す", () => {
    expect(
      compareGamesByDateTimeDesc(game("a", "2026-09-01", "10:00:00"), game("b", "2026-09-01", "10:00:00"))
    ).toBe(0);
    expect(compareGamesByDateTimeDesc(game("a", "2026-09-01", null), game("b", "2026-09-01", ""))).toBe(0);
  });
});

describe("byGameDateTimeDesc", () => {
  interface StatRow {
    game_id: string;
    games: GameDateTime | null;
  }

  const compare = byGameDateTimeDesc<StatRow>(
    (row) => row.games,
    (a, b) => compareStringAsc(a.game_id, b.game_id)
  );

  it("紐づく試合の日時順に並べ、日時が同じ行はタイブレークで固定する", () => {
    const rows: StatRow[] = [
      { game_id: "g3", games: { game_date: "2026-09-01", start_time: null } },
      { game_id: "g2", games: { game_date: "2026-09-01", start_time: "09:00:00" } },
      { game_id: "g1", games: { game_date: "2026-09-01", start_time: "09:00:00" } },
      { game_id: "g4", games: { game_date: "2026-09-05", start_time: null } },
      { game_id: "g5", games: { game_date: "2026-09-01", start_time: "14:00:00" } },
    ];
    expect([...rows].sort(compare).map((r) => r.game_id)).toEqual([
      "g4",
      "g5",
      "g1",
      "g2",
      "g3",
    ]);
  });

  it("試合が取れない行は試合のある行より後ろにし、その中はタイブレークで並べる", () => {
    const rows: StatRow[] = [
      { game_id: "z", games: null },
      { game_id: "old", games: { game_date: "2020-01-01", start_time: null } },
      { game_id: "a", games: null },
    ];
    expect([...rows].sort(compare).map((r) => r.game_id)).toEqual(["old", "a", "z"]);
  });
});
