import { describe, expect, it } from "vitest";
import { buildLineUserRow, isLineUserRowUpToDate } from "./line-user-row";

const row = buildLineUserRow(
  "user-1",
  "U123",
  "山田",
  "https://profile.line-scdn.net/a"
);

describe("buildLineUserRow", () => {
  it("LINE のプロフィールを表示名にも入れる（今までの upsert と同じ列）", () => {
    expect(row).toEqual({
      id: "user-1",
      line_id: "U123",
      line_display_name: "山田",
      line_picture_url: "https://profile.line-scdn.net/a",
      display_name: "山田",
    });
  });

  it("写真がなければ null", () => {
    expect(
      buildLineUserRow("user-1", "U123", "山田").line_picture_url
    ).toBeNull();
    expect(
      buildLineUserRow("user-1", "U123", "山田", "").line_picture_url
    ).toBeNull();
  });
});

describe("isLineUserRowUpToDate", () => {
  it("登録済みの行が同じ内容なら書き込まない", () => {
    expect(isLineUserRowUpToDate({ ...row, email: "x@example.com" }, row)).toBe(
      true
    );
  });

  it("行が無い（初回ログイン）なら書き込む", () => {
    expect(isLineUserRowUpToDate(null, row)).toBe(false);
    expect(isLineUserRowUpToDate(undefined, row)).toBe(false);
  });

  it("どれか 1 列でも違えば書き込む（LINE の名前・写真の変更、アプリで変えた表示名を LINE の名前に戻す）", () => {
    expect(
      isLineUserRowUpToDate({ ...row, line_display_name: "山田太郎" }, row)
    ).toBe(false);
    expect(isLineUserRowUpToDate({ ...row, line_picture_url: null }, row)).toBe(
      false
    );
    expect(isLineUserRowUpToDate({ ...row, display_name: "やまだ" }, row)).toBe(
      false
    );
    expect(isLineUserRowUpToDate({ ...row, line_id: "U999" }, row)).toBe(false);
  });

  it("本人の行でなければ書き込む", () => {
    expect(isLineUserRowUpToDate({ ...row, id: "user-2" }, row)).toBe(false);
  });

  it("写真なしは null と undefined を同じに扱う", () => {
    const noPicture = buildLineUserRow("user-1", "U123", "山田");
    expect(
      isLineUserRowUpToDate(
        {
          id: "user-1",
          line_id: "U123",
          line_display_name: "山田",
          display_name: "山田",
        },
        noPicture
      )
    ).toBe(true);
  });
});
