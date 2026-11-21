import { describe, expect, it } from "vitest";
import {
  buildGradeAmounts,
  buildPeriodInvoices,
  buildPeriodItemDescription,
  chooseDefaultGuardians,
  formatGrade,
  getFeeAmountForGrade,
  type BillingGuardian,
  type BillingPlayer,
} from "./period-billing";

const guardian = (userId: string, linkedAt: string): BillingGuardian => ({
  userId,
  displayName: userId,
  linkedAt,
});
const player = (
  id: string,
  grade: number | null,
  guardians: BillingGuardian[]
): BillingPlayer => ({
  id,
  name: `選手${id}`,
  grade,
  guardians,
});

describe("getFeeAmountForGrade", () => {
  const gradeAmounts = [
    { grade: 1, amount: 12000 },
    { grade: 4, amount: 18000 },
    { grade: 6, amount: 0 },
  ];

  it("学年別の金額があればその金額", () => {
    expect(getFeeAmountForGrade(15000, gradeAmounts, 4)).toBe(18000);
    expect(getFeeAmountForGrade(15000, gradeAmounts, 1)).toBe(12000);
  });

  it("学年別の金額が 0 円ならそのまま 0 円", () => {
    expect(getFeeAmountForGrade(15000, gradeAmounts, 6)).toBe(0);
  });

  it("学年別の金額がない学年・学年が未設定の選手は基本の金額", () => {
    expect(getFeeAmountForGrade(15000, gradeAmounts, 3)).toBe(15000);
    expect(getFeeAmountForGrade(15000, gradeAmounts, null)).toBe(15000);
    expect(getFeeAmountForGrade(15000, gradeAmounts, undefined)).toBe(15000);
    expect(getFeeAmountForGrade(15000, [], 4)).toBe(15000);
  });
});

describe("formatGrade / buildPeriodItemDescription", () => {
  it("学年を表示用にする", () => {
    expect(formatGrade(4)).toBe("4年");
    expect(formatGrade(null)).toBe("");
  });

  it("明細の名前に学年と選手名を入れる", () => {
    expect(
      buildPeriodItemDescription("会費", { name: "山田太郎", grade: 4 })
    ).toBe("会費（4年 山田太郎）");
    expect(
      buildPeriodItemDescription("会費", { name: "山田太郎", grade: null })
    ).toBe("会費（山田太郎）");
  });
});

describe("chooseDefaultGuardians", () => {
  it("保護者が 1 人ならその人", () => {
    expect(
      chooseDefaultGuardians([
        player("p1", 4, [guardian("father", "2026-04-01")]),
      ])
    ).toEqual({ p1: "father" });
  });

  it("保護者が複数なら、紐づけを先に登録した人", () => {
    expect(
      chooseDefaultGuardians([
        player("p1", 4, [
          guardian("father", "2026-05-01T00:00:00Z"),
          guardian("mother", "2026-04-01T00:00:00Z"),
        ]),
      ])
    ).toEqual({ p1: "mother" });
  });

  it("兄弟は、2 人とも担当している保護者にそろえる", () => {
    const result = chooseDefaultGuardians([
      // 兄は父が先に登録、弟は母だけが登録 → 2 人とも担当している母にそろえる
      player("older", 5, [
        guardian("father", "2026-04-01"),
        guardian("mother", "2026-04-10"),
      ]),
      player("younger", 2, [guardian("mother", "2026-06-01")]),
    ]);
    expect(result).toEqual({ older: "mother", younger: "mother" });
  });

  it("兄弟を 2 人とも担当する保護者が 2 人いれば、先に登録した人にそろえる", () => {
    const result = chooseDefaultGuardians([
      player("older", 5, [
        guardian("father", "2026-04-02"),
        guardian("mother", "2026-04-01"),
      ]),
      // 弟は父の紐づけのほうが早いが、兄と同じ母にそろえる
      player("younger", 2, [
        guardian("father", "2026-05-01"),
        guardian("mother", "2026-05-02"),
      ]),
    ]);
    expect(result).toEqual({ older: "mother", younger: "mother" });
  });

  it("保護者がいない選手は null", () => {
    expect(chooseDefaultGuardians([player("p1", 4, [])])).toEqual({ p1: null });
    expect(chooseDefaultGuardians([])).toEqual({});
  });
});

describe("buildPeriodInvoices", () => {
  const father = guardian("father", "2026-04-01");
  const mother = guardian("mother", "2026-04-01");
  const older = player("older", 5, [father]);
  const younger = player("younger", 2, [father]);
  const other = player("other", 4, [mother]);

  it("同じ保護者あての選手は 1 通にまとめ、明細に選手ごとの会費を並べる", () => {
    expect(
      buildPeriodInvoices(
        [
          { player: older, guardianUserId: "father", amount: 18000 },
          { player: other, guardianUserId: "mother", amount: 16000 },
          { player: younger, guardianUserId: "father", amount: 12000 },
        ],
        "会費"
      )
    ).toEqual([
      {
        targetUserId: "father",
        items: [
          {
            playerId: "older",
            description: "会費（5年 選手older）",
            amount: 18000,
          },
          {
            playerId: "younger",
            description: "会費（2年 選手younger）",
            amount: 12000,
          },
        ],
        total: 30000,
      },
      {
        targetUserId: "mother",
        items: [
          {
            playerId: "other",
            description: "会費（4年 選手other）",
            amount: 16000,
          },
        ],
        total: 16000,
      },
    ]);
  });

  it("兄弟でも請求先が違えば別の請求になる", () => {
    const drafts = buildPeriodInvoices(
      [
        { player: older, guardianUserId: "father", amount: 18000 },
        { player: younger, guardianUserId: "mother", amount: 12000 },
      ],
      "会費"
    );
    expect(drafts.map((d) => [d.targetUserId, d.total])).toEqual([
      ["father", 18000],
      ["mother", 12000],
    ]);
  });

  it("指定がなければ請求もない", () => {
    expect(buildPeriodInvoices([], "会費")).toEqual([]);
  });
});

describe("buildGradeAmounts", () => {
  const GRADES = [1, 2, 3, 4, 5, 6];

  it("入力のある学年だけを登録用の値にする", () => {
    expect(
      buildGradeAmounts({ 1: "12000", 4: "18,000", 6: " ¥0 " }, GRADES)
    ).toEqual({
      amounts: [
        { grade: 1, amount: 12000 },
        { grade: 4, amount: 18000 },
        { grade: 6, amount: 0 },
      ],
      error: null,
    });
  });

  it("すべて空欄なら学年別の金額なし", () => {
    expect(buildGradeAmounts({}, GRADES)).toEqual({ amounts: [], error: null });
    expect(buildGradeAmounts({ 1: "", 2: "  " }, GRADES)).toEqual({
      amounts: [],
      error: null,
    });
  });

  it("整数でない・負の金額はエラーにする", () => {
    expect(buildGradeAmounts({ 3: "abc" }, GRADES).error).toBe(
      "3年の金額を 0 以上の整数で入力してください"
    );
    expect(buildGradeAmounts({ 3: "-100" }, GRADES).error).toBe(
      "3年の金額を 0 以上の整数で入力してください"
    );
    expect(buildGradeAmounts({ 3: "12.5" }, GRADES).error).toBe(
      "3年の金額を 0 以上の整数で入力してください"
    );
  });
});
