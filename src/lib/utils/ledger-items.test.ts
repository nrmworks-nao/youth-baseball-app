import { describe, expect, it } from "vitest";
import {
  buildLedgerItems,
  LEDGER_ITEM_MAX_ROWS,
  parseLedgerAmount,
  sumLedgerItemRows,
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
