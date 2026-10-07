import { describe, expect, it } from "vitest";
import { toAttendanceNote } from "./attendance-note";

describe("toAttendanceNote", () => {
  it("前後の空白を除いて返す", () => {
    expect(toAttendanceNote("  16:30過ぎにあがります。 \n")).toBe("16:30過ぎにあがります。");
  });

  it("空・空白だけ・未入力は null（保存済みのコメントを消す）", () => {
    expect(toAttendanceNote("")).toBeNull();
    expect(toAttendanceNote("   \n ")).toBeNull();
    expect(toAttendanceNote(null)).toBeNull();
    expect(toAttendanceNote(undefined)).toBeNull();
  });

  it("途中の改行・空白はそのまま残す", () => {
    expect(toAttendanceNote("遅れます\n15時ごろ")).toBe("遅れます\n15時ごろ");
  });
});
