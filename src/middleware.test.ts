import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "./middleware";

function run(path: string) {
  return middleware(new NextRequest(`http://localhost${path}`));
}

describe("middleware", () => {
  it("利用規約・プライバシーポリシーは未ログインでも閲覧できる（ログインへ移動させない）", () => {
    for (const path of ["/terms", "/privacy"]) {
      const res = run(path);
      expect(res.headers.get("location")).toBeNull();
      expect(res.headers.get("x-middleware-next")).toBe("1");
    }
  });

  it("未ログインで認証が必要なページを開くとログインへ移動する", () => {
    const res = run("/home");
    expect(res.headers.get("location")).toBe("http://localhost/login?redirect=%2Fhome");
  });
});
