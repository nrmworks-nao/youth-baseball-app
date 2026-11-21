import { describe, expect, it } from "vitest";
import {
  detectReceiptRegions,
  normalizeReceiptText,
  parseReceiptDate,
  parseReceiptItems,
  parseReceiptRegions,
  parseReceiptStoreName,
  parseReceiptTotal,
  parseTrailingAmount,
  sumReceiptItems,
  type OcrLine,
} from "./receipt-parse";

describe("normalizeReceiptText", () => {
  it("全角の英数字・記号を半角にし、空白をまとめる", () => {
    expect(normalizeReceiptText("　合計　　￥１，２３４　")).toBe(
      "合計 ¥1,234"
    );
  });

  it("1 文字ずつ空白で区切られた日本語は詰める", () => {
    expect(normalizeReceiptText("ス ポ ー ツ ド リ ン ク")).toBe(
      "スポーツドリンク"
    );
  });

  it("単語の間の空白は残す", () => {
    expect(normalizeReceiptText("スポーツデポ 横浜店")).toBe(
      "スポーツデポ 横浜店"
    );
  });
});

describe("parseReceiptDate", () => {
  it.each([
    ["2026/11/21", "2026-11-21"],
    ["2026-11-21 14:32", "2026-11-21"],
    ["2026.1.5", "2026-01-05"],
    ["2026年11月15日(日) 14:32", "2026-11-15"],
    ["２０２６年１１月２１日", "2026-11-21"],
    ["2026 年 11 月 21 日", "2026-11-21"],
    ["令和8年11月21日", "2026-11-21"],
    ["令和元年5月1日", "2019-05-01"],
    ["R8.11.21", "2026-11-21"],
    ["26-11-21", "2026-11-21"],
    ["26/11/21 10:05", "2026-11-21"],
  ])("%s → %s", (text, expected) => {
    expect(parseReceiptDate(text)).toBe(expected);
  });

  it.each([
    "TEL 045-123-4567",
    "2026/13/01",
    "2026/02/30",
    "レジ0003 担当:田中",
    "合計 ¥9,838",
    "",
  ])("日付でない文字列は null: %s", (text) => {
    expect(parseReceiptDate(text)).toBeNull();
  });
});

describe("parseTrailingAmount", () => {
  it.each([
    ["軟式ボール ¥6,380", 6380, "軟式ボール"],
    ["合計¥9,838", 9838, "合計"],
    ["バッティング手袋 2480", 2480, "バッティング手袋"],
    ["テーピング 880円", 880, "テーピング"],
    ["スポーツドリンク 2L ¥298*", 298, "スポーツドリンク 2L"],
    ["お茶 ¥150※", 150, "お茶"],
    ["パン 120軽", 120, "パン"],
    ["(内消費税等 ¥880)", 880, "(内消費税等"],
    ["￥１，２３４", 1234, ""],
  ])("%s → %i", (text, amount, label) => {
    expect(parseTrailingAmount(text)).toEqual({ amount, label });
  });

  it("OCR で誤読された円記号（\\・Y・\\Y）を金額の印として扱う", () => {
    expect(
      parseTrailingAmount("軟式ボール J号 1ダース       \\Y6,380")
    ).toEqual({
      amount: 6380,
      label: "軟式ボール J号 1ダース",
    });
    expect(parseTrailingAmount("テーピング 38mm          Y880")).toEqual({
      amount: 880,
      label: "テーピング 38mm",
    });
    expect(parseTrailingAmount("合計      \\9.838")).toEqual({
      amount: 9838,
      label: "合計",
    });
    expect(parseTrailingAmount("小計      \\9,.838")).toEqual({
      amount: 9838,
      label: "小計",
    });
  });

  it("金額部分の誤読（O→0、l・I→1）を補正する", () => {
    expect(parseTrailingAmount("ガムテープ ¥1,O8O")).toEqual({
      amount: 1080,
      label: "ガムテープ",
    });
    expect(parseTrailingAmount("ノート l50")).toEqual({
      amount: 150,
      label: "ノート",
    });
  });

  it("「-」「▲」の付いた金額は負の値にする", () => {
    expect(parseTrailingAmount("値引        -200")).toEqual({
      amount: -200,
      label: "値引",
    });
    expect(parseTrailingAmount("値引-200")).toEqual({
      amount: -200,
      label: "値引",
    });
    expect(parseTrailingAmount("割引 ▲50")).toEqual({
      amount: -50,
      label: "割引",
    });
    expect(parseTrailingAmount("クーポン -¥100")).toEqual({
      amount: -100,
      label: "クーポン",
    });
    expect(parseTrailingAmount("クーポン ¥-100")).toEqual({
      amount: -100,
      label: "クーポン",
    });
  });

  it.each([
    "レジ0003",
    "TEL 045-123-4567",
    "2026年11月15日(日) 14:32",
    "テーピング 38mm",
    "スポーツデポ 横浜店",
    "数量 12.5",
    "No.A12345678901",
    "",
  ])("行末が金額でない文字列は null: %s", (text) => {
    expect(parseTrailingAmount(text)).toBeNull();
  });
});

describe("parseReceiptTotal", () => {
  it("「合計」の行の金額を返し、小計・お預り・お釣り・内消費税は合計にしない", () => {
    expect(
      parseReceiptTotal([
        "小計 ¥9,838",
        "(内消費税等 ¥880)",
        "合計 ¥9,838",
        "お預り ¥10,000",
        "お釣り ¥162",
      ])
    ).toBe(9838);
  });

  it("お預りが合計より大きくても合計にしない", () => {
    expect(
      parseReceiptTotal(["お預り ¥10,000", "合計 ¥1,234", "お釣り ¥8,766"])
    ).toBe(1234);
  });

  it("「総合計」を「合計」より優先する", () => {
    expect(parseReceiptTotal(["合計 ¥1,000", "総合計 ¥1,100"])).toBe(1100);
  });

  it.each([
    ["お買上げ計 ¥3,300", 3300],
    ["お買上計 ¥3,300", 3300],
    ["税込合計 ¥2,200", 2200],
    ["合 計 ¥500", 500],
  ])("%s → %i", (line, expected) => {
    expect(parseReceiptTotal([line])).toBe(expected);
  });

  it("「合計点数」など金額でない行は合計にしない", () => {
    expect(parseReceiptTotal(["合計点数 5点", "合計 ¥980"])).toBe(980);
  });

  it("合計を表す語がないときは、支払い・税の行を除いた最大の金額を返す", () => {
    expect(parseReceiptTotal(["\\9.838"])).toBe(9838);
    expect(parseReceiptTotal(["¥300", "¥1,200", "お預り ¥5,000"])).toBe(1200);
  });

  it("金額がなければ null", () => {
    expect(parseReceiptTotal(["合計", "ありがとうございました"])).toBeNull();
  });
});

describe("parseReceiptStoreName", () => {
  it("最初の店名らしい行を返す", () => {
    expect(
      parseReceiptStoreName(["スポーツデポ 横浜店", "TEL 045-123-4567"])
    ).toBe("スポーツデポ 横浜店");
  });

  it("見出し・電話番号・日付・記号だけの行は飛ばす", () => {
    expect(
      parseReceiptStoreName([
        "領収証",
        "----",
        "TEL 045-123-4567",
        "2026/11/21",
        "山田スポーツ",
      ])
    ).toBe("山田スポーツ");
  });

  it("見つからなければ null", () => {
    expect(parseReceiptStoreName(["", "**"])).toBeNull();
  });
});

describe("parseReceiptItems", () => {
  it("行末の金額と品名に分ける", () => {
    expect(
      parseReceiptItems([
        "軟式ボール J号 1ダース       \\Y6,380",
        "バッティング手袋         \\Y2,480",
        "スポーツドリンク 2L*        Y298",
        "テーピング 38mm          Y880",
      ])
    ).toEqual([
      { name: "軟式ボール J号 1ダース", amount: 6380 },
      { name: "バッティング手袋", amount: 2480 },
      { name: "スポーツドリンク 2L*", amount: 298 },
      { name: "テーピング 38mm", amount: 880 },
    ]);
  });

  it("値引きは負の金額にする（符号がなくても「値引」「割引」「クーポン」は負）", () => {
    expect(
      parseReceiptItems(["値引 -200", "割引 ▲50", "クーポン値引 100"])
    ).toEqual([
      { name: "値引", amount: -200 },
      { name: "割引", amount: -50 },
      { name: "クーポン値引", amount: -100 },
    ]);
  });

  it("小計・合計・支払い・店舗情報の行は明細にしない", () => {
    expect(
      parseReceiptItems([
        "お茶 ¥150",
        "小計 ¥150",
        "合計 ¥150",
        "お預り ¥200",
        "お釣り ¥50",
        "レジ 0003",
        "現金 ¥200",
      ])
    ).toEqual([{ name: "お茶", amount: 150 }]);
  });

  it("品名の行と、数量・単価と金額の行を 1 つの明細にまとめる", () => {
    expect(
      parseReceiptItems([
        "スポーツドリンク",
        "  2個 x 単149   ¥298",
        "お茶 ¥150",
      ])
    ).toEqual([
      { name: "スポーツドリンク", amount: 298 },
      { name: "お茶", amount: 150 },
    ]);
  });

  it("品名のない金額だけの行は明細にしない", () => {
    expect(parseReceiptItems(["¥298", "お茶 ¥150"])).toEqual([
      { name: "お茶", amount: 150 },
    ]);
  });

  it("金額のない行は明細にしない", () => {
    expect(parseReceiptItems(["ありがとうございました", ""])).toEqual([]);
  });
});

describe("sumReceiptItems", () => {
  it("値引きを含めて合計する", () => {
    expect(
      sumReceiptItems([
        { name: "A", amount: 500 },
        { name: "値引", amount: -200 },
      ])
    ).toBe(300);
    expect(sumReceiptItems([])).toBe(0);
  });
});

describe("parseReceiptRegions", () => {
  it("枠ごとの文字列から読取り結果を作る", () => {
    expect(
      parseReceiptRegions([
        { type: "store", lines: ["スポーツデポ 横浜店"] },
        { type: "date", lines: ["2026年11月15日(日) 14:32"] },
        { type: "items", lines: ["軟式ボール ¥6,380", "値引 -200"] },
        { type: "total", lines: ["合計 ¥6,180"] },
      ])
    ).toEqual({
      storeName: "スポーツデポ 横浜店",
      date: "2026-11-15",
      total: 6180,
      items: [
        { name: "軟式ボール", amount: 6380 },
        { name: "値引", amount: -200 },
      ],
    });
  });

  it("同じ種類の枠が複数あるとき、明細はつなげ、ほかは最初に読み取れたものを使う", () => {
    expect(
      parseReceiptRegions([
        { type: "date", lines: ["読み取れない"] },
        { type: "date", lines: ["2026/11/21"] },
        { type: "items", lines: ["お茶 ¥150"] },
        { type: "items", lines: ["パン ¥120"] },
        { type: "total", lines: ["合計 ¥270"] },
        { type: "total", lines: ["合計 ¥999"] },
      ])
    ).toEqual({
      storeName: null,
      date: "2026-11-21",
      total: 270,
      items: [
        { name: "お茶", amount: 150 },
        { name: "パン", amount: 120 },
      ],
    });
  });

  it("枠がなければすべて空", () => {
    expect(parseReceiptRegions([])).toEqual({
      storeName: null,
      date: null,
      total: null,
      items: [],
    });
  });
});

describe("detectReceiptRegions", () => {
  // 実際の OCR 結果（[x0, y0, x1, y1, 文字列]）。720 x 1100 の画像
  const RAW: [number, number, number, number, string][] = [
    [184, 53, 546, 91, "スポーツデポ 横浜店"],
    [151, 122, 378, 143, "TEL 045-123-4567"],
    [61, 170, 414, 201, "2026年11月15日(日) 14:32"],
    [66, 228, 284, 253, "レジ0003 担当:田中"],
    [61, 288, 658, 337, "軟式ボール J号 1ダース       \\Y6,380"],
    [62, 355, 658, 385, "バッティング手袋         \\Y2,480"],
    [63, 410, 658, 437, "スポーツドリンク 2ビ        Y298"],
    [
      61,
      465,
      658,
      493,
      "値引                                                      -200",
    ],
    [63, 520, 658, 548, "テーピング 38mm          Y880"],
    [
      61,
      595,
      658,
      625,
      "小計                                                  Y9,838",
    ],
    [62, 651, 657, 679, "(内消費税等               ya80)"],
    [
      62,
      711,
      658,
      757,
      "合計                                          \\9.838",
    ],
    [
      63,
      780,
      658,
      809,
      "お預り                                         \\10,000",
    ],
    [63, 837, 658, 865, "お釣り               Y162"],
  ];
  const lines: OcrLine[] = RAW.map(([x0, y0, x1, y1, text]) => ({
    text,
    box: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 },
  }));
  const contains = (outer: OcrLine["box"], inner: OcrLine["box"]) =>
    outer.x <= inner.x &&
    outer.y <= inner.y &&
    outer.x + outer.width >= inner.x + inner.width &&
    outer.y + outer.height >= inner.y + inner.height;

  it("店名・日付・明細・合計の枠を 1 つずつ推定する", () => {
    const regions = detectReceiptRegions(lines, 720, 1100);
    expect(regions.map((r) => r.type)).toEqual([
      "store",
      "date",
      "items",
      "total",
    ]);

    const byType = Object.fromEntries(regions.map((r) => [r.type, r.box]));
    expect(contains(byType.store, lines[0].box)).toBe(true);
    expect(contains(byType.date, lines[2].box)).toBe(true);
    expect(contains(byType.total, lines[11].box)).toBe(true);
    // 明細の枠は 5 行の明細をすべて含み、レジ番号の行と小計の行は含まない
    for (const index of [4, 5, 6, 7, 8])
      expect(contains(byType.items, lines[index].box)).toBe(true);
    expect(byType.items.y).toBeGreaterThan(
      lines[3].box.y + lines[3].box.height
    );
    expect(byType.items.y + byType.items.height).toBeLessThan(lines[9].box.y);
  });

  it("行の順番が入れ替わっていても位置で判断する", () => {
    const regions = detectReceiptRegions([...lines].reverse(), 720, 1100);
    expect(regions.map((r) => r.type)).toEqual([
      "store",
      "date",
      "items",
      "total",
    ]);
  });

  it("枠は画像の範囲に収める", () => {
    const regions = detectReceiptRegions(
      [{ text: "合計 ¥500", box: { x: 0, y: 0, width: 100, height: 20 } }],
      100,
      20
    );
    const total = regions.find((r) => r.type === "total");
    expect(total?.box).toEqual({ x: 0, y: 0, width: 100, height: 20 });
  });

  it("推定できない種類の枠は返さない", () => {
    const regions = detectReceiptRegions(
      [
        {
          text: "ありがとうございました",
          box: { x: 10, y: 10, width: 200, height: 20 },
        },
      ],
      400,
      600
    );
    expect(regions.map((r) => r.type)).toEqual(["store"]);
    expect(detectReceiptRegions([], 400, 600)).toEqual([]);
  });

  it("日付がレシートの下にあっても明細の範囲を狭めない", () => {
    const bottomDate: OcrLine[] = [
      { text: "山田スポーツ", box: { x: 10, y: 10, width: 200, height: 20 } },
      { text: "お茶 ¥150", box: { x: 10, y: 50, width: 300, height: 20 } },
      { text: "パン ¥120", box: { x: 10, y: 80, width: 300, height: 20 } },
      { text: "合計 ¥270", box: { x: 10, y: 120, width: 300, height: 20 } },
      {
        text: "2026/11/21 10:00",
        box: { x: 10, y: 160, width: 200, height: 20 },
      },
    ];
    const regions = detectReceiptRegions(bottomDate, 400, 600);
    const items = regions.find((r) => r.type === "items");
    expect(items).toBeDefined();
    expect(items && items.box.y <= 50).toBe(true);
    expect(items && items.box.y + items.box.height >= 100).toBe(true);
  });
});
