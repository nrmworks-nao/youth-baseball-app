import { describe, expect, it } from "vitest";
import {
  buildPeriodDefs,
  findPeriodInstance,
  formatPeriodRange,
  getPeriodInstance,
  listPeriodInstances,
  orderPeriodDefs,
  shiftPeriodInstance,
  type AccountingPeriodDef,
} from "./accounting-period";

// 前期 = 4〜9 月、後期 = 10〜3 月
const HALF: AccountingPeriodDef[] = [
  { name: "前期", start_month: 4, sort_order: 0 },
  { name: "後期", start_month: 10, sort_order: 1 },
];
// 10 月始まりの年度（上期 = 10〜3 月、下期 = 4〜9 月）
const OCT_START: AccountingPeriodDef[] = [
  { name: "上期", start_month: 10, sort_order: 0 },
  { name: "下期", start_month: 4, sort_order: 1 },
];
const YEARLY: AccountingPeriodDef[] = [
  { name: "年間", start_month: 1, sort_order: 0 },
];
const QUARTERS: AccountingPeriodDef[] = [
  { name: "1Q", start_month: 4, sort_order: 0 },
  { name: "2Q", start_month: 7, sort_order: 1 },
  { name: "3Q", start_month: 10, sort_order: 2 },
  { name: "4Q", start_month: 1, sort_order: 3 },
];

describe("getPeriodInstance", () => {
  it("前期は 4/1〜9/30", () => {
    expect(getPeriodInstance(HALF, 2026, 0)).toEqual({
      key: "2026-0",
      name: "前期",
      fiscalYear: 2026,
      index: 0,
      label: "2026年度 前期",
      startDate: "2026-04-01",
      endDate: "2026-09-30",
      endExclusive: "2026-10-01",
      months: 6,
    });
  });

  it("後期は 10/1〜翌年 3/31 で、年度は始まりの年", () => {
    expect(getPeriodInstance(HALF, 2026, 1)).toMatchObject({
      label: "2026年度 後期",
      startDate: "2026-10-01",
      endDate: "2027-03-31",
      endExclusive: "2027-04-01",
      months: 6,
    });
  });

  it("期が 1 つなら 1 年間", () => {
    expect(getPeriodInstance(YEARLY, 2026, 0)).toMatchObject({
      label: "2026年度 年間",
      startDate: "2026-01-01",
      endDate: "2026-12-31",
      months: 12,
    });
  });

  it("うるう年の 2 月末で終わる期", () => {
    const defs: AccountingPeriodDef[] = [
      { name: "A", start_month: 3, sort_order: 0 },
      { name: "B", start_month: 9, sort_order: 1 },
    ];
    expect(getPeriodInstance(defs, 2027, 1)).toMatchObject({
      startDate: "2027-09-01",
      endDate: "2028-02-29",
    });
    expect(getPeriodInstance(defs, 2026, 1)).toMatchObject({
      endDate: "2027-02-28",
    });
  });

  it("定義がない・順番が範囲外なら null", () => {
    expect(getPeriodInstance([], 2026, 0)).toBeNull();
    expect(getPeriodInstance(HALF, 2026, 2)).toBeNull();
    expect(getPeriodInstance(HALF, 2026, -1)).toBeNull();
  });

  it("sort_order の順番で並べてから数える", () => {
    expect(getPeriodInstance([...HALF].reverse(), 2026, 0)).toMatchObject({
      name: "前期",
    });
  });
});

describe("findPeriodInstance", () => {
  it.each([
    ["2026-04-01", "2026年度 前期"],
    ["2026-09-30", "2026年度 前期"],
    ["2026-10-01", "2026年度 後期"],
    ["2026-11-21", "2026年度 後期"],
    ["2027-01-15", "2026年度 後期"],
    ["2027-03-31", "2026年度 後期"],
    ["2027-04-01", "2027年度 前期"],
    ["2026-03-31", "2025年度 後期"],
  ])("%s は %s", (date, label) => {
    expect(findPeriodInstance(HALF, date)?.label).toBe(label);
  });

  it("10 月始まりの年度", () => {
    expect(findPeriodInstance(OCT_START, "2026-11-21")?.label).toBe(
      "2026年度 上期"
    );
    expect(findPeriodInstance(OCT_START, "2027-04-01")?.label).toBe(
      "2026年度 下期"
    );
    expect(findPeriodInstance(OCT_START, "2026-09-30")?.label).toBe(
      "2025年度 下期"
    );
  });

  it("四半期（年をまたぐ 4Q）", () => {
    expect(findPeriodInstance(QUARTERS, "2027-02-10")).toMatchObject({
      label: "2026年度 4Q",
      startDate: "2027-01-01",
      endDate: "2027-03-31",
      months: 3,
    });
  });

  it("どの日も、見つかった期の範囲に入っている", () => {
    for (const defs of [HALF, OCT_START, YEARLY, QUARTERS]) {
      for (let month = 1; month <= 12; month++) {
        const date = `2026-${String(month).padStart(2, "0")}-15`;
        const period = findPeriodInstance(defs, date);
        expect(period).not.toBeNull();
        expect(
          period && period.startDate <= date && date < period.endExclusive
        ).toBe(true);
      }
    }
  });

  it("定義がない・日付が読めなければ null", () => {
    expect(findPeriodInstance([], "2026-04-01")).toBeNull();
    expect(findPeriodInstance(HALF, "")).toBeNull();
  });
});

describe("shiftPeriodInstance / listPeriodInstances", () => {
  it("前後の期に移る（年度をまたぐ）", () => {
    const current = findPeriodInstance(HALF, "2026-11-21");
    expect(current && shiftPeriodInstance(HALF, current, -1)?.label).toBe(
      "2026年度 前期"
    );
    expect(current && shiftPeriodInstance(HALF, current, 1)?.label).toBe(
      "2027年度 前期"
    );
    expect(current && shiftPeriodInstance(HALF, current, -3)?.label).toBe(
      "2025年度 前期"
    );
  });

  it("期はすき間なくつながる", () => {
    const current = findPeriodInstance(QUARTERS, "2026-05-01");
    const next = current && shiftPeriodInstance(QUARTERS, current, 1);
    expect(next?.startDate).toBe(current?.endExclusive);
  });

  it("選択肢は新しい順", () => {
    expect(
      listPeriodInstances(HALF, "2026-11-21", { past: 2, future: 1 }).map(
        (p) => p.label
      )
    ).toEqual([
      "2027年度 前期",
      "2026年度 後期",
      "2026年度 前期",
      "2025年度 後期",
    ]);
    expect(
      listPeriodInstances([], "2026-11-21", { past: 2, future: 1 })
    ).toEqual([]);
  });
});

describe("formatPeriodRange", () => {
  it("範囲を表示用にする", () => {
    const period = getPeriodInstance(HALF, 2026, 1);
    expect(period && formatPeriodRange(period)).toBe("2026/10/1〜2027/3/31");
  });
});

describe("orderPeriodDefs", () => {
  it("sort_order の小さい順", () => {
    expect(orderPeriodDefs([...QUARTERS].reverse()).map((d) => d.name)).toEqual(
      ["1Q", "2Q", "3Q", "4Q"]
    );
  });
});

describe("buildPeriodDefs", () => {
  it("1 行目を年度の始まりにして順番を付ける", () => {
    expect(
      buildPeriodDefs([
        { name: " 前期 ", startMonth: "4" },
        { name: "後期", startMonth: "10" },
      ])
    ).toEqual({ defs: HALF, error: null });
  });

  it("2 行目以降は年度の始まりから数えて早い順に並べ替える", () => {
    expect(
      buildPeriodDefs([
        { name: "1Q", startMonth: "4" },
        { name: "4Q", startMonth: "1" },
        { name: "3Q", startMonth: "10" },
        { name: "2Q", startMonth: "7" },
      ])
    ).toEqual({ defs: QUARTERS, error: null });
  });

  it("10 月を 1 行目にすると 10 月始まりの年度になる", () => {
    expect(
      buildPeriodDefs([
        { name: "上期", startMonth: "10" },
        { name: "下期", startMonth: "4" },
      ])
    ).toEqual({ defs: OCT_START, error: null });
  });

  it("0 行は設定なし", () => {
    expect(buildPeriodDefs([])).toEqual({ defs: [], error: null });
  });

  it("入力の誤りはエラーにする", () => {
    expect(buildPeriodDefs([{ name: "", startMonth: "4" }]).error).toBe(
      "1 行目の期の名前を入力してください"
    );
    expect(buildPeriodDefs([{ name: "前期", startMonth: "" }]).error).toBe(
      "1 行目の始まりの月を選んでください"
    );
    expect(buildPeriodDefs([{ name: "前期", startMonth: "13" }]).error).toBe(
      "1 行目の始まりの月を選んでください"
    );
    expect(
      buildPeriodDefs([{ name: "あ".repeat(21), startMonth: "4" }]).error
    ).toContain("20 文字以内");
    expect(
      buildPeriodDefs([
        { name: "前期", startMonth: "4" },
        { name: "後期", startMonth: "4" },
      ]).error
    ).toBe("始まりの月が同じ期があります（4月）");
    expect(
      buildPeriodDefs([
        { name: "前期", startMonth: "4" },
        { name: "前期", startMonth: "10" },
      ]).error
    ).toBe("同じ名前の期があります（前期）");
    expect(
      buildPeriodDefs(
        Array.from({ length: 13 }, (_, i) => ({
          name: `期${i}`,
          startMonth: String((i % 12) + 1),
        }))
      ).error
    ).toBe("期は 12 個までです");
  });
});
