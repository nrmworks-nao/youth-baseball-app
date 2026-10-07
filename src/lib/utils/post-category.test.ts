import { describe, expect, it } from "vitest";
import {
  APP_AUTHOR_NAME,
  POST_CATEGORY_CONFIG,
  getPostAuthorName,
  getSelectablePostCategories,
  isAppPost,
} from "./post-category";

describe("getSelectablePostCategories", () => {
  it("チーム管理者には「その他」の右に「アプリ」を出す", () => {
    expect(
      getSelectablePostCategories({ isTeamAdmin: true }).map((c) => c.label)
    ).toEqual(["練習", "試合", "事務連絡", "会計", "その他", "アプリ"]);
  });

  it("チーム管理者以外には「アプリ」を出さない", () => {
    const values = getSelectablePostCategories({
      isTeamAdmin: false,
      currentCategory: "other",
    }).map((c) => c.value);
    expect(values).not.toContain("app");
    expect(values).toHaveLength(5);
  });

  it("編集中の投稿が「アプリ」なら、チーム管理者以外にも今のカテゴリとして出す", () => {
    const values = getSelectablePostCategories({
      isTeamAdmin: false,
      currentCategory: "app",
    }).map((c) => c.value);
    expect(values).toContain("app");
  });
});

describe("getPostAuthorName", () => {
  it("アプリからの連絡は個人名の代わりに「アプリ」", () => {
    expect(getPostAuthorName("app", "テスト監督")).toBe(APP_AUTHOR_NAME);
    expect(getPostAuthorName("app", null, "")).toBe("アプリ");
  });

  it("それ以外は表示名、なければ fallback", () => {
    expect(getPostAuthorName("other", "テスト監督")).toBe("テスト監督");
    expect(getPostAuthorName(null, null)).toBe("不明");
    expect(getPostAuthorName("practice", "", "")).toBe("");
  });
});

describe("isAppPost / POST_CATEGORY_CONFIG", () => {
  it("app だけがアプリからの連絡", () => {
    expect(isAppPost("app")).toBe(true);
    expect(isAppPost("other")).toBe(false);
    expect(isAppPost(null)).toBe(false);
  });

  it("ラベル・色の定義に「アプリ」がある", () => {
    expect(POST_CATEGORY_CONFIG.app.label).toBe("アプリ");
    expect(POST_CATEGORY_CONFIG.other.label).toBe("その他");
  });
});
