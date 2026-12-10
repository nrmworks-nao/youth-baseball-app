import { describe, expect, it } from "vitest";
import { isLiffBrowser } from "./liff-browser";

describe("isLiffBrowser", () => {
  it("LIFF ブラウザ（User-Agent に LIFF を含む）は true", () => {
    expect(
      isLiffBrowser(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.0.0 LIFF"
      )
    ).toBe(true);
  });

  it("LINE の通常のアプリ内ブラウザ（Line/x.y.z だけ）は false（シェアされたリンクから来た人にはランディングページを見せる）", () => {
    expect(
      isLiffBrowser(
        "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36 Line/14.0.0/IAB"
      )
    ).toBe(false);
  });

  it("通常のブラウザ・空・未指定は false", () => {
    expect(
      isLiffBrowser(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
      )
    ).toBe(false);
    expect(isLiffBrowser("")).toBe(false);
    expect(isLiffBrowser(null)).toBe(false);
    expect(isLiffBrowser(undefined)).toBe(false);
  });
});
