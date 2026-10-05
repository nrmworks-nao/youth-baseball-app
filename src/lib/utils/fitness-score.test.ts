import { describe, expect, it } from "vitest";
import type { PlayerFitnessRecord } from "@/types";
import {
  FITNESS_SCORE_KEYS,
  getFitnessRadarData,
  getFitnessScore,
  getFitnessScoreRows,
} from "./fitness-score";

function record(values: Partial<PlayerFitnessRecord>): PlayerFitnessRecord {
  return {
    id: "r1",
    player_id: "p1",
    team_id: "t1",
    measured_at: "2026-10-01",
    recorded_by: "u1",
    created_at: "2026-10-01T00:00:00+00:00",
    updated_at: "2026-10-01T00:00:00+00:00",
    ...values,
  };
}

describe("getFitnessScore: ソフトボール投げ（新体力テスト 6〜11歳 項目別得点表）", () => {
  it("男子: 各得点の下限ちょうどでその得点になる", () => {
    const cases: [number, number][] = [
      [40, 10],
      [35, 9],
      [30, 8],
      [24, 7],
      [18, 6],
      [13, 5],
      [10, 4],
      [7, 3],
      [5, 2],
      [4, 1],
      [0, 1],
    ];
    for (const [value, score] of cases) {
      expect(getFitnessScore("softball_throw", value, "male"), `${value}m`).toBe(score);
    }
  });

  it("男子: 境界の直前（小数）はメートル未満を切り捨てて一つ下の得点", () => {
    expect(getFitnessScore("softball_throw", 39.9, "male")).toBe(9);
    expect(getFitnessScore("softball_throw", 40, "male")).toBe(10);
    expect(getFitnessScore("softball_throw", 23.9, "male")).toBe(6);
    expect(getFitnessScore("softball_throw", 24, "male")).toBe(7);
    expect(getFitnessScore("softball_throw", 24.9, "male")).toBe(7);
    expect(getFitnessScore("softball_throw", 4.9, "male")).toBe(1);
    expect(getFitnessScore("softball_throw", 5, "male")).toBe(2);
    expect(getFitnessScore("softball_throw", 60.5, "male")).toBe(10);
  });

  it("女子: 各得点の下限ちょうどでその得点になる", () => {
    const cases: [number, number][] = [
      [25, 10],
      [21, 9],
      [17, 8],
      [14, 7],
      [11, 6],
      [8, 5],
      [6, 4],
      [5, 3],
      [4, 2],
      [3, 1],
      [0, 1],
    ];
    for (const [value, score] of cases) {
      expect(getFitnessScore("softball_throw", value, "female"), `${value}m`).toBe(score);
    }
  });

  it("女子: 境界の直前（小数）はメートル未満を切り捨てて一つ下の得点", () => {
    expect(getFitnessScore("softball_throw", 24.9, "female")).toBe(9);
    expect(getFitnessScore("softball_throw", 25, "female")).toBe(10);
    expect(getFitnessScore("softball_throw", 5.9, "female")).toBe(3);
    expect(getFitnessScore("softball_throw", 6, "female")).toBe(4);
    expect(getFitnessScore("softball_throw", 4.9, "female")).toBe(2);
    expect(getFitnessScore("softball_throw", 5, "female")).toBe(3);
    expect(getFitnessScore("softball_throw", 3.9, "female")).toBe(1);
    expect(getFitnessScore("softball_throw", 4, "female")).toBe(2);
  });

  it("浮動小数の誤差で境界を誤らない", () => {
    // (4 + 0.1) - 0.1 は 3.9999999999999996 になるが、4m として扱う
    const nearlyFour = 4 + 0.1 - 0.1;
    expect(nearlyFour).toBeLessThan(4);
    expect(getFitnessScore("softball_throw", nearlyFour, "female")).toBe(2);
  });

  it("値がなければ null", () => {
    expect(getFitnessScore("softball_throw", null, "male")).toBeNull();
    expect(getFitnessScore("softball_throw", undefined, "female")).toBeNull();
  });
});

describe("getFitnessScore: 既存の種目は変わらない", () => {
  it("握力・50m走の境界", () => {
    expect(getFitnessScore("grip_strength", 25.9, "male")).toBe(9);
    expect(getFitnessScore("grip_strength", 26, "male")).toBe(10);
    expect(getFitnessScore("sprint_50m", 8.0, "male")).toBe(10);
    expect(getFitnessScore("sprint_50m", 8.04, "male")).toBe(9);
    expect(getFitnessScore("sprint_50m", 13.3, "female")).toBe(1);
  });
});

describe("得点を出す種目の並び", () => {
  it("ソフトボール投げは立ち幅跳びの次（最後）", () => {
    expect(FITNESS_SCORE_KEYS).toEqual([
      "grip_strength",
      "sit_ups",
      "flexibility",
      "shuttle_run",
      "sprint_50m",
      "standing_jump",
      "softball_throw",
    ]);
  });

  it("レーダーチャートは7軸で、ソフトボール投げは立ち幅跳びの次", () => {
    const data = getFitnessRadarData(
      record({
        grip_strength: 20,
        sit_ups: 20,
        flexibility: 38,
        shuttle_run: 57,
        sprint_50m: 8.5,
        standing_jump: 168,
        softball_throw: 30,
        throw_distance: 45,
      }),
      "male"
    );
    expect(data.map((d) => d.subject)).toEqual([
      "握力",
      "上体起こし",
      "長座体前屈",
      "シャトルラン",
      "50m走",
      "立ち幅跳び",
      "ソフト投げ",
    ]);
    expect(data.every((d) => d.value === 8 && d.fullMark === 10)).toBe(true);
  });

  it("カードの行: 立ち幅跳び → ソフトボール投げ（得点あり）→ 遠投（記録のみ）", () => {
    const rows = getFitnessScoreRows(
      record({ standing_jump: 150, softball_throw: 19.5, throw_distance: 40 }),
      "female"
    );
    expect(rows.map((r) => [r.field.key, r.valueText, r.score])).toEqual([
      ["standing_jump", "150", 7],
      ["softball_throw", "19.5", 8],
      ["throw_distance", "40", null],
    ]);
  });

  it("ソフトボール投げの記録がなければ行もレーダーの軸も出さない", () => {
    const r = record({ grip_strength: 20, sit_ups: 20, standing_jump: 168 });
    expect(getFitnessScoreRows(r, "male").map((row) => row.field.key)).toEqual([
      "grip_strength",
      "sit_ups",
      "standing_jump",
    ]);
    expect(getFitnessRadarData(r, "male")).toHaveLength(3);
  });

  it("性別が未登録ならソフトボール投げも記録だけ（得点 null）", () => {
    const rows = getFitnessScoreRows(record({ softball_throw: 30 }), null);
    expect(rows).toHaveLength(1);
    expect(rows[0].score).toBeNull();
  });
});
