import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LandingPage } from "./landing-page";
import {
  LANDING_CATCH_COPY,
  LANDING_CATCH_COPY_PARTS,
  LANDING_CTA_LABEL,
  LANDING_DESCRIPTION,
  LANDING_FEATURES,
  LANDING_FREE_HEADING,
  LANDING_OG_IMAGE,
  LANDING_SCREENSHOTS,
  LANDING_TITLE,
} from "@/lib/constants/landing";
import { existsSync } from "node:fs";
import path from "node:path";

const html = renderToStaticMarkup(createElement(LandingPage));

/** html の中で needle が最初に出る位置（無ければ失敗させる） */
function positionOf(needle: string): number {
  const index = html.indexOf(needle);
  expect(index, `「${needle}」が見つからない`).toBeGreaterThanOrEqual(0);
  return index;
}

describe("LandingPage", () => {
  it("キャッチコピー → 主な機能 → 画面イメージ → 無料の明示 → CTA → フッター の順に並ぶ", () => {
    const order = [
      positionOf(LANDING_CATCH_COPY_PARTS[0]),
      positionOf('id="landing-features"'),
      positionOf('id="landing-screens"'),
      positionOf(LANDING_FREE_HEADING),
      positionOf('id="landing-cta"'),
      positionOf("<footer"),
    ];
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("キャッチコピーを見出し（h1）に全文表示する", () => {
    const h1 = html.slice(positionOf("<h1"), positionOf("</h1>")).replace(/<[^>]+>/g, "");
    expect(h1).toBe(LANDING_CATCH_COPY);
  });

  it("主な機能として 出欠・連絡・試合記録・会計・アルバム・LINE 共有 を紹介する", () => {
    expect(LANDING_FEATURES.map((f) => f.icon)).toEqual([
      "attendance",
      "posts",
      "games",
      "accounting",
      "albums",
      "line",
    ]);
    for (const feature of LANDING_FEATURES) {
      positionOf(feature.title);
      positionOf(feature.description);
    }
  });

  it("CTA「無料でチームを作成する」は新規登録（/register）へのリンク", () => {
    expect(LANDING_CTA_LABEL).toBe("無料でチームを作成する");
    const ctaLinks = html.match(/<a [^>]*href="\/register"[^>]*>無料でチームを作成する/g) ?? [];
    // キャッチコピーの下と、ページ下部の CTA の 2 か所
    expect(ctaLinks).toHaveLength(2);
  });

  it("ログイン済みでない人がログインへ進むリンクがある", () => {
    expect(html).toContain('href="/login"');
  });

  it("フッターに利用規約・プライバシーポリシーへのリンクと問い合わせ先がある", () => {
    const footer = html.slice(positionOf("<footer"));
    expect(footer).toContain('href="/terms"');
    expect(footer).toContain('href="/privacy"');
    expect(footer).toContain('href="mailto:info@nrmworks.jp"');
    expect(footer).toContain("info@nrmworks.jp");
  });

  it("スクリーンショットは設定（LANDING_SCREENSHOTS）の画像を alt 付きで表示し、ファイルが public にある", () => {
    expect(LANDING_SCREENSHOTS.map((shot) => shot.src)).toEqual([
      "/landing/screenshot-calendar.png",
      "/landing/screenshot-posts.png",
      "/landing/screenshot-games.png",
      "/landing/screenshot-score.png",
      "/landing/screenshot-accounting.png",
      "/landing/screenshot-kids.png",
    ]);
    expect(html.match(/<figure>/g)).toHaveLength(LANDING_SCREENSHOTS.length);
    for (const shot of LANDING_SCREENSHOTS) {
      expect(html).toContain(`alt="${shot.alt}"`);
      positionOf(shot.caption);
      expect(existsSync(path.join(process.cwd(), "public", shot.src))).toBe(true);
    }
  });

  it("OGP 画像のファイルが public にあり、title・description に「無料」と「少年野球」が入っている", () => {
    expect(existsSync(path.join(process.cwd(), "public", LANDING_OG_IMAGE.path))).toBe(true);
    for (const text of [LANDING_TITLE, LANDING_DESCRIPTION]) {
      expect(text).toContain("少年野球");
      expect(text).toContain("無料");
    }
  });
});
