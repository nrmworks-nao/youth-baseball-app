import { describe, expect, it } from "vitest";
import {
  buildLedgerItems,
  describeLedgerDeleteExtras,
  isLedgerEntryEditable,
  LEDGER_ITEM_MAX_ROWS,
  parseLedgerAmount,
  sumLedgerItemRows,
  toLedgerItemRows,
  withExistingCategory,
  type LedgerItemRow,
} from "./ledger-items";

const row = (
  name: string,
  amount: string,
  key = `${name}-${amount}`
): LedgerItemRow => ({ key, name, amount });

describe("parseLedgerAmount", () => {
  it.each([
    ["1200", 1200],
    ["1,200", 1200],
    ["¥1,200", 1200],
    ["１２００", 1200],
    ["-200", -200],
    [" 300 円", 300],
    ["0", 0],
  ])("%s → %i", (value, expected) => {
    expect(parseLedgerAmount(value)).toBe(expected);
  });

  it.each(["", "abc", "12.5", "1-2", "--5"])(
    "整数でない値は null: %s",
    (value) => {
      expect(parseLedgerAmount(value)).toBeNull();
    }
  );
});

describe("buildLedgerItems", () => {
  it("入力された明細を登録用の値にする（前後の空白は除く）", () => {
    expect(
      buildLedgerItems([row(" 軟式ボール ", "6,380"), row("値引", "-200")])
    ).toEqual({
      items: [
        { name: "軟式ボール", amount: 6380 },
        { name: "値引", amount: -200 },
      ],
      error: null,
    });
  });

  it("品名も金額も空の行は無視する", () => {
    expect(
      buildLedgerItems([row("", ""), row("お茶", "150"), row("  ", " ")])
    ).toEqual({
      items: [{ name: "お茶", amount: 150 }],
      error: null,
    });
    expect(buildLedgerItems([])).toEqual({ items: [], error: null });
  });

  it("品名がない行はエラーにする", () => {
    expect(buildLedgerItems([row("お茶", "150"), row("", "200")])).toEqual({
      items: null,
      error: "明細 2 行目の品名を入力してください",
    });
  });

  it("金額が整数でない・0 の行はエラーにする", () => {
    expect(buildLedgerItems([row("お茶", "abc")]).error).toContain(
      "明細 1 行目の金額"
    );
    expect(buildLedgerItems([row("お茶", "")]).error).toContain(
      "明細 1 行目の金額"
    );
    expect(buildLedgerItems([row("お茶", "0")]).error).toContain(
      "明細 1 行目の金額"
    );
  });

  it("品名が長すぎる行はエラーにする", () => {
    expect(buildLedgerItems([row("あ".repeat(201), "100")]).error).toContain(
      "200 文字以内"
    );
    expect(buildLedgerItems([row("あ".repeat(200), "100")]).error).toBeNull();
  });

  it("行数が上限を超えるとエラーにする", () => {
    const rows = Array.from({ length: LEDGER_ITEM_MAX_ROWS + 1 }, (_, i) =>
      row(`品${i}`, "100", String(i))
    );
    expect(buildLedgerItems(rows).error).toBe("明細は 100 行までです");
    expect(
      buildLedgerItems(rows.slice(0, LEDGER_ITEM_MAX_ROWS)).error
    ).toBeNull();
  });
});

describe("sumLedgerItemRows", () => {
  it("値引きを含めて合計し、読めない金額は 0 として数える", () => {
    expect(
      sumLedgerItemRows([
        row("A", "500"),
        row("値引", "-200"),
        row("B", "abc"),
        row("C", ""),
      ])
    ).toBe(300);
    expect(sumLedgerItemRows([])).toBe(0);
  });
});

describe("isLedgerEntryEditable", () => {
  it("手入力の収支（payment_id なし）は修正できる", () => {
    expect(isLedgerEntryEditable({})).toBe(true);
    expect(isLedgerEntryEditable({ payment_id: undefined })).toBe(true);
    // DB からは null で返る
    expect(
      isLedgerEntryEditable({ payment_id: null } as unknown as {
        payment_id?: string;
      })
    ).toBe(true);
  });

  it("入金記録から自動計上された収支（payment_id あり）は修正できない", () => {
    expect(isLedgerEntryEditable({ payment_id: "payment-1" })).toBe(false);
  });
});

describe("toLedgerItemRows", () => {
  const keys = () => {
    let n = 0;
    return () => `k${++n}`;
  };

  it("登録済みの明細を sort_order の順に入力行にする（金額は文字列。値引きは負のまま）", () => {
    expect(
      toLedgerItemRows(
        [
          { name: "値引", amount: -200, sort_order: 2 },
          { name: "軟式ボール", amount: 6380, sort_order: 1 },
        ],
        keys()
      )
    ).toEqual([
      { key: "k1", name: "軟式ボール", amount: "6380" },
      { key: "k2", name: "値引", amount: "-200" },
    ]);
  });

  it("明細がなければ空の配列を返す。元の配列は並べ替えない", () => {
    expect(toLedgerItemRows(undefined, keys())).toEqual([]);
    expect(toLedgerItemRows([], keys())).toEqual([]);
    const items = [
      { name: "b", amount: 2, sort_order: 2 },
      { name: "a", amount: 1, sort_order: 1 },
    ];
    toLedgerItemRows(items, keys());
    expect(items.map((item) => item.name)).toEqual(["b", "a"]);
  });

  it("入力行は、そのまま保存用の値に戻せる", () => {
    const rows = toLedgerItemRows(
      [
        { name: "お茶", amount: 150, sort_order: 1 },
        { name: "値引", amount: -50, sort_order: 2 },
      ],
      keys()
    );
    expect(buildLedgerItems(rows)).toEqual({
      items: [
        { name: "お茶", amount: 150 },
        { name: "値引", amount: -50 },
      ],
      error: null,
    });
    expect(sumLedgerItemRows(rows)).toBe(100);
  });
});

describe("withExistingCategory", () => {
  const options = ["月会費", "寄付", "その他"];

  it("選択肢にある値のときは、選択肢をそのまま返す", () => {
    expect(withExistingCategory(options, "寄付")).toEqual(options);
  });

  it("選択肢にない登録済みの値は、選択肢の先頭に加える", () => {
    expect(withExistingCategory(options, "会費")).toEqual([
      "会費",
      "月会費",
      "寄付",
      "その他",
    ]);
  });

  it("登録済みの値がなければ、選択肢をそのまま返す（元の配列は変えない）", () => {
    expect(withExistingCategory(options, null)).toEqual(options);
    expect(withExistingCategory(options, undefined)).toEqual(options);
    expect(withExistingCategory(options, "")).toEqual(options);
    const result = withExistingCategory(options, "会費");
    expect(result).not.toBe(options);
    expect(options).toHaveLength(3);
  });
});

describe("describeLedgerDeleteExtras", () => {
  it("明細と領収書画像の両方があるときは、両方が消えることを伝える", () => {
    expect(describeLedgerDeleteExtras(3, true)).toBe(
      "明細 3 件と領収書画像も一緒に削除されます。"
    );
  });

  it("どちらか一方だけのときは、あるものだけを伝える", () => {
    expect(describeLedgerDeleteExtras(2, false)).toBe(
      "明細 2 件も一緒に削除されます。"
    );
    expect(describeLedgerDeleteExtras(0, true)).toBe(
      "領収書画像も一緒に削除されます。"
    );
  });

  it("どちらもないときは、ないことを伝える", () => {
    expect(describeLedgerDeleteExtras(0, false)).toBe(
      "この収支には明細・領収書画像はありません。"
    );
  });
});
