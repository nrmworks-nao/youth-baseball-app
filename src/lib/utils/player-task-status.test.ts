import { describe, expect, it } from "vitest";
import { countOpenTasksByPlayer, isOpenPlayerTask } from "./player-task-status";

describe("isOpenPlayerTask", () => {
  it("cleared_at が null なら取り組み中", () => {
    expect(isOpenPlayerTask({ cleared_at: null })).toBe(true);
  });

  it("cleared_at があればクリア済み", () => {
    expect(isOpenPlayerTask({ cleared_at: "2026-10-01T00:00:00Z" })).toBe(false);
  });
});

describe("countOpenTasksByPlayer", () => {
  it("取り組み中の課題だけを選手ごとに数える", () => {
    const counts = countOpenTasksByPlayer([
      { player_id: "a", cleared_at: null },
      { player_id: "a", cleared_at: null },
      { player_id: "a", cleared_at: "2026-10-01T00:00:00Z" },
      { player_id: "b", cleared_at: null },
      { player_id: "c", cleared_at: "2026-10-02T00:00:00Z" },
    ]);
    expect(counts.get("a")).toBe(2);
    expect(counts.get("b")).toBe(1);
    // クリア済みしかない選手はキーを持たない（表示側で 0）
    expect(counts.has("c")).toBe(false);
  });

  it("空配列なら空の Map", () => {
    expect(countOpenTasksByPlayer([]).size).toBe(0);
  });
});
