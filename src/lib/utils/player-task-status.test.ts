import { describe, expect, it } from "vitest";
import { isOpenPlayerTask, toOpenTaskCountMap } from "./player-task-status";

describe("isOpenPlayerTask", () => {
  it("cleared_at が null なら取り組み中", () => {
    expect(isOpenPlayerTask({ cleared_at: null })).toBe(true);
  });

  it("cleared_at があればクリア済み", () => {
    expect(isOpenPlayerTask({ cleared_at: "2026-10-01T00:00:00Z" })).toBe(false);
  });
});

describe("toOpenTaskCountMap", () => {
  it("関数の結果を選手 ID → 件数の Map にする", () => {
    const counts = toOpenTaskCountMap([
      { player_id: "a", open_count: 2 },
      { player_id: "b", open_count: 1 },
    ]);
    expect(counts.get("a")).toBe(2);
    expect(counts.get("b")).toBe(1);
    // 結果に出てこない選手はキーを持たない（表示側で 0）
    expect(counts.has("c")).toBe(false);
  });

  it("0 行・null なら空の Map（全員 0 件）", () => {
    expect(toOpenTaskCountMap([]).size).toBe(0);
    expect(toOpenTaskCountMap(null).size).toBe(0);
  });

  it("形が違えば例外（取得失敗として扱う）", () => {
    expect(() => toOpenTaskCountMap({ player_id: "a", open_count: 1 })).toThrow();
    expect(() => toOpenTaskCountMap([{ player_id: "a", open_count: "1" }])).toThrow();
    expect(() => toOpenTaskCountMap([{ player_id: "a", open_count: -1 }])).toThrow();
    expect(() => toOpenTaskCountMap([{ open_count: 1 }])).toThrow();
  });
});
