import { describe, expect, it } from "vitest";
import {
  LEGAL_CONTACT_EMAIL,
  LEGAL_CONTACT_TEXT,
  LEGAL_IS_DRAFT,
  LEGAL_UPDATED_LABEL,
  LEGAL_VERSION,
} from "./legal";

describe("利用規約・プライバシーポリシーの共通設定", () => {
  it("文面は確定済みで、ページ上部の「公開準備中の案」を出さない", () => {
    expect(LEGAL_IS_DRAFT).toBe(false);
  });

  it("問い合わせ窓口はメールとアプリ内の「バグ報告」の両方を案内する", () => {
    expect(LEGAL_CONTACT_EMAIL).toBe("info@nrmworks.jp");
    expect(LEGAL_CONTACT_TEXT).toContain("info@nrmworks.jp");
    expect(LEGAL_CONTACT_TEXT).toContain("バグ報告");
  });

  it("版（同意記録に使う）と表示用の改定日が同じ日を指す", () => {
    expect(LEGAL_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const [year, month, day] = LEGAL_VERSION.split("-").map(Number);
    expect(LEGAL_UPDATED_LABEL).toBe(`${year}年${month}月${day}日`);
  });
});
