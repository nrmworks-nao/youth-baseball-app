import { describe, expect, it } from "vitest";
import {
  FIELDING_NUMBERS,
  POSITIONS,
  formatPositionLabel,
  formatPositionShort,
} from "./baseball";

describe("守備位置の番号付きの表示", () => {
  it("1〜9 の守備位置は番号を前に付ける", () => {
    expect(POSITIONS.map((p) => formatPositionLabel(p.value))).toEqual([
      "1 投手",
      "2 捕手",
      "3 一塁",
      "4 二塁",
      "5 三塁",
      "6 遊撃",
      "7 左翼",
      "8 中堅",
      "9 右翼",
      "DH",
    ]);
    expect(formatPositionShort("CF")).toBe("8中");
  });

  it("DH など番号のない守備位置・未知のコード・未設定", () => {
    expect(formatPositionLabel("DH")).toBe("DH");
    expect(formatPositionShort("DH")).toBe("DH");
    expect(formatPositionLabel("XX")).toBe("XX");
    expect(formatPositionLabel("")).toBe("");
    expect(formatPositionLabel(null)).toBe("");
  });

  it("守備番号は守備位置の定数から作る（DH は含めない）", () => {
    expect(FIELDING_NUMBERS).toEqual({
      P: 1, C: 2, "1B": 3, "2B": 4, "3B": 5, SS: 6, LF: 7, CF: 8, RF: 9,
    });
  });
});
