import { describe, expect, it } from "vitest";
import {
  TENTATIVE_CONFIRM_OPTIONS,
  getTentativeConfirmLabel,
  isTentativeConfirmType,
} from "./event-types";

describe("仮予定の確定先", () => {
  it("確定ボタンは 練習 → 練習試合 → 大会 の順で、大会は公式戦（game）", () => {
    expect(TENTATIVE_CONFIRM_OPTIONS).toEqual([
      { value: "practice", label: "練習" },
      { value: "practice_game", label: "練習試合" },
      { value: "game", label: "大会" },
    ]);
  });

  it("練習・練習試合・公式戦だけを確定先として許可する", () => {
    expect(isTentativeConfirmType("practice")).toBe(true);
    expect(isTentativeConfirmType("practice_game")).toBe(true);
    expect(isTentativeConfirmType("game")).toBe(true);
    expect(isTentativeConfirmType("tentative")).toBe(false);
    expect(isTentativeConfirmType("joint_practice")).toBe(false);
    expect(isTentativeConfirmType("day_off")).toBe(false);
    expect(isTentativeConfirmType("other")).toBe(false);
  });

  it("確定先の呼び名はボタンと同じ（公式戦は「大会」）", () => {
    expect(getTentativeConfirmLabel("practice")).toBe("練習");
    expect(getTentativeConfirmLabel("practice_game")).toBe("練習試合");
    expect(getTentativeConfirmLabel("game")).toBe("大会");
    expect(getTentativeConfirmLabel("joint_practice")).toBe("合同練習");
  });
});
