import { describe, expect, it } from "vitest";
import { getSiteUrl } from "./site-url";

describe("getSiteUrl", () => {
  it("NEXT_PUBLIC_APP_URL があれば最優先で使う（末尾のパスや / は落とす）", () => {
    expect(
      getSiteUrl({
        NEXT_PUBLIC_APP_URL: "https://app.example.com/",
        VERCEL_ENV: "preview",
        VERCEL_URL: "preview-abc.vercel.app",
        VERCEL_PROJECT_PRODUCTION_URL: "prod.example.com",
      })
    ).toBe("https://app.example.com");
  });

  it("Vercel の Preview では、そのデプロイの URL を使う", () => {
    expect(
      getSiteUrl({
        VERCEL_ENV: "preview",
        VERCEL_URL: "preview-abc.vercel.app",
        VERCEL_PROJECT_PRODUCTION_URL: "prod.example.com",
      })
    ).toBe("https://preview-abc.vercel.app");
  });

  it("Vercel の本番では本番ドメインを使う（デプロイごとの URL より優先）", () => {
    expect(
      getSiteUrl({
        VERCEL_ENV: "production",
        VERCEL_URL: "deploy-xyz.vercel.app",
        VERCEL_PROJECT_PRODUCTION_URL: "prod.example.com",
      })
    ).toBe("https://prod.example.com");
  });

  it("本番ドメインが無ければデプロイの URL を使う", () => {
    expect(getSiteUrl({ VERCEL_ENV: "production", VERCEL_URL: "deploy-xyz.vercel.app" })).toBe(
      "https://deploy-xyz.vercel.app"
    );
  });

  it("何も設定されていない・空文字・URL として解釈できない値のときはローカルの URL を返す", () => {
    expect(getSiteUrl({})).toBe("http://localhost:3000");
    expect(getSiteUrl({ NEXT_PUBLIC_APP_URL: "  " })).toBe("http://localhost:3000");
    expect(getSiteUrl({ NEXT_PUBLIC_APP_URL: "http://" })).toBe("http://localhost:3000");
  });
});
