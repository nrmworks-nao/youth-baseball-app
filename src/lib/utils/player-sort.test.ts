import { describe, expect, it } from "vitest";
import {
  comparePlayersBy,
  comparePlayersDefault,
  type SortablePlayer,
} from "./player-sort";

const p = (name: string, grade?: number | null, number?: number | null): SortablePlayer => ({
  name,
  grade,
  number,
});

describe("comparePlayersBy", () => {
  it("学年を昇順・降順で比較し、未設定は 0 扱い", () => {
    expect(comparePlayersBy(p("a", 3), p("b", 5), "grade", "asc")).toBeLessThan(0);
    expect(comparePlayersBy(p("a", 3), p("b", 5), "grade", "desc")).toBeGreaterThan(0);
    expect(comparePlayersBy(p("a", null), p("b", 1), "grade", "desc")).toBeGreaterThan(0);
  });

  it("背番号の未設定は 999 扱い", () => {
    expect(comparePlayersBy(p("a", 1, null), p("b", 1, 10), "number", "asc")).toBeGreaterThan(0);
  });

  it("名前は ja ロケールで比較する", () => {
    expect(comparePlayersBy(p("あ"), p("い"), "name", "asc")).toBeLessThan(0);
    expect(comparePlayersBy(p("あ"), p("い"), "name", "desc")).toBeGreaterThan(0);
  });
});

describe("comparePlayersDefault", () => {
  it("学年の降順 → 名前の昇順で並べ、学年未設定は末尾", () => {
    const list = [p("う", 4), p("い", 6), p("え", null), p("あ", 4), p("お", 6)];
    expect([...list].sort(comparePlayersDefault).map((x) => x.name)).toEqual([
      "い",
      "お",
      "あ",
      "う",
      "え",
    ]);
  });
});
