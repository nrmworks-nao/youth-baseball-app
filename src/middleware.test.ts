import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "./middleware";

function run(path: string, cookie?: string) {
  return middleware(
    new NextRequest(`http://localhost${path}`, cookie ? { headers: { cookie } } : undefined)
  );
}

const AUTH_COOKIE = "sb-abcdefghijklmnopqrst-auth-token=dummy";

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

  it("ログイン済みで認証が必要なページを開くとそのまま表示する", () => {
    const res = run("/home", AUTH_COOKIE);
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });

  describe("ルート（/）のランディングページ", () => {
    it("未ログインではランディングページを表示する（ログインへ移動させない）", () => {
      const res = run("/");
      expect(res.headers.get("location")).toBeNull();
      expect(res.headers.get("x-middleware-next")).toBe("1");
    });

    it("ログイン済み（認証 Cookie あり）は従来どおりホームへ移動する", () => {
      for (const cookie of [AUTH_COOKIE, "sb-access-token=dummy", "sb-refresh-token=dummy"]) {
        const res = run("/", cookie);
        expect(res.headers.get("location")).toBe("http://localhost/home");
      }
    });

    it("LIFF の認証コールバック付きの / は、未ログインでもログイン済みでもパラメータを保ったままログインへ移動する", () => {
      for (const cookie of [undefined, AUTH_COOKIE]) {
        const res = run("/?code=abc&state=xyz&liffClientId=123", cookie);
        expect(res.headers.get("location")).toBe(
          "http://localhost/login?code=abc&state=xyz&liffClientId=123"
        );
      }
    });

    it("新規登録・ログインは未ログインでも開ける（CTA の遷移先）", () => {
      for (const path of ["/register", "/login"]) {
        const res = run(path);
        expect(res.headers.get("location")).toBeNull();
        expect(res.headers.get("x-middleware-next")).toBe("1");
      }
    });

    it("ランディングページの画像（スクリーンショット・OGP 画像）は未ログインでも取得できる", () => {
      for (const path of ["/landing/screenshot-calendar.png", "/og-image.png", "/app-icon.png"]) {
        const res = run(path);
        expect(res.headers.get("location")).toBeNull();
        expect(res.headers.get("x-middleware-next")).toBe("1");
      }
    });
  });
});
