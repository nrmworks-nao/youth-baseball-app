import { describe, expect, it } from "vitest";
import { splitTextWithUrls } from "./linkify";
import {
  buildAndroidYouTubeIntentUrl,
  isYouTubeUrl,
  withOpenExternalBrowser,
} from "./youtube-link";

const url = (value: string) => ({ type: "url", value, href: value });
const text = (value: string) => ({ type: "text", value });

describe("splitTextWithUrls", () => {
  it("URL がなければテキスト 1 件", () => {
    expect(splitTextWithUrls("素振り100回")).toEqual([text("素振り100回")]);
  });

  it("空文字は空配列", () => {
    expect(splitTextWithUrls("")).toEqual([]);
  });

  it("文中の URL を前後のテキストと分ける", () => {
    expect(
      splitTextWithUrls("参考 https://www.youtube.com/watch?v=abc を見る")
    ).toEqual([
      text("参考 "),
      url("https://www.youtube.com/watch?v=abc"),
      text(" を見る"),
    ]);
  });

  it("日本語に直結した URL は日本語の手前で終える", () => {
    expect(splitTextWithUrls("動画https://youtu.be/abcを見て")).toEqual([
      text("動画"),
      url("https://youtu.be/abc"),
      text("を見て"),
    ]);
  });

  it("全角括弧・全角空白で URL を終える", () => {
    expect(splitTextWithUrls("（https://example.com/a）　次")).toEqual([
      text("（"),
      url("https://example.com/a"),
      text("）　次"),
    ]);
  });

  it("末尾の句読点は URL に含めない", () => {
    expect(splitTextWithUrls("https://example.com/a.")).toEqual([
      url("https://example.com/a"),
      text("."),
    ]);
    expect(splitTextWithUrls("見て https://example.com/a?b=1!")).toEqual([
      text("見て "),
      url("https://example.com/a?b=1"),
      text("!"),
    ]);
  });

  it("URL を囲む半角括弧は URL に含めない", () => {
    expect(splitTextWithUrls("(https://example.com/a)")).toEqual([
      text("("),
      url("https://example.com/a"),
      text(")"),
    ]);
  });

  it("URL 内の対応する括弧は URL に含める", () => {
    expect(
      splitTextWithUrls("https://ja.wikipedia.org/wiki/Foo_(bar)")
    ).toEqual([url("https://ja.wikipedia.org/wiki/Foo_(bar)")]);
    expect(
      splitTextWithUrls("(https://ja.wikipedia.org/wiki/Foo_(bar))")
    ).toEqual([
      text("("),
      url("https://ja.wikipedia.org/wiki/Foo_(bar)"),
      text(")"),
    ]);
  });

  it("複数の URL と改行を含むテキスト", () => {
    expect(
      splitTextWithUrls(
        "1本目\nhttps://youtu.be/a\n2本目 http://example.com/b\n\n以上"
      )
    ).toEqual([
      text("1本目\n"),
      url("https://youtu.be/a"),
      text("\n2本目 "),
      url("http://example.com/b"),
      text("\n\n以上"),
    ]);
  });

  it("スキームの大文字小文字は区別しない", () => {
    expect(splitTextWithUrls("HTTPS://Example.com/A")).toEqual([
      url("HTTPS://Example.com/A"),
    ]);
  });

  it("javascript: などはリンクにしない", () => {
    expect(splitTextWithUrls("javascript:alert(1)")).toEqual([
      text("javascript:alert(1)"),
    ]);
    expect(splitTextWithUrls("ftp://example.com/a")).toEqual([
      text("ftp://example.com/a"),
    ]);
  });

  it("URL として解釈できないものはテキストのまま", () => {
    expect(splitTextWithUrls("https://. と http://[")).toEqual([
      text("https://. と http://["),
    ]);
  });
});

describe("isYouTubeUrl", () => {
  it.each([
    "https://youtube.com/watch?v=abc",
    "https://www.youtube.com/watch?v=abc",
    "https://m.youtube.com/watch?v=abc",
    "https://music.youtube.com/watch?v=abc",
    "https://youtu.be/abc",
    "http://www.youtube.com/shorts/abc",
    "https://WWW.YouTube.com/watch?v=abc",
  ])("%s は YouTube", (value) => {
    expect(isYouTubeUrl(value)).toBe(true);
  });

  it.each([
    "https://youtube.com.example.com/watch?v=abc",
    "https://example.com/youtube.com",
    "https://notyoutube.com/watch?v=abc",
    "https://www.youtube.com:8443/watch?v=abc",
    "https://user@www.youtube.com/watch?v=abc",
    "https://www.youtube.com@example.com/",
    "javascript:alert(1)//youtube.com",
    "not a url",
  ])("%s は YouTube ではない", (value) => {
    expect(isYouTubeUrl(value)).toBe(false);
  });
});

describe("buildAndroidYouTubeIntentUrl", () => {
  it("package・scheme・fallback を入れた intent URL にする", () => {
    const original = "https://www.youtube.com/watch?v=abc&t=30s";
    expect(buildAndroidYouTubeIntentUrl(original)).toBe(
      "intent://www.youtube.com/watch?v=abc&t=30s#Intent;scheme=https;" +
        "package=com.google.android.youtube;" +
        `S.browser_fallback_url=${encodeURIComponent(original)};end`
    );
  });

  it("youtu.be の短縮 URL もパスを保つ", () => {
    const original = "https://youtu.be/abc?si=x";
    expect(buildAndroidYouTubeIntentUrl(original)).toBe(
      "intent://youtu.be/abc?si=x#Intent;scheme=https;package=com.google.android.youtube;" +
        "S.browser_fallback_url=https%3A%2F%2Fyoutu.be%2Fabc%3Fsi%3Dx;end"
    );
  });
});

describe("withOpenExternalBrowser", () => {
  it("クエリがなければ ?openExternalBrowser=1 を付ける", () => {
    expect(withOpenExternalBrowser("https://youtu.be/abc")).toBe(
      "https://youtu.be/abc?openExternalBrowser=1"
    );
  });

  it("既存のクエリは残して末尾に付ける", () => {
    expect(
      withOpenExternalBrowser("https://www.youtube.com/watch?v=abc&t=30")
    ).toBe("https://www.youtube.com/watch?v=abc&t=30&openExternalBrowser=1");
  });

  it("ハッシュはクエリの後ろに残す", () => {
    expect(
      withOpenExternalBrowser("https://example.com/page?a=1#section")
    ).toBe("https://example.com/page?a=1&openExternalBrowser=1#section");
    expect(withOpenExternalBrowser("https://example.com/page#section")).toBe(
      "https://example.com/page?openExternalBrowser=1#section"
    );
  });

  it("すでに openExternalBrowser があれば重複させない", () => {
    expect(
      withOpenExternalBrowser("https://youtu.be/abc?openExternalBrowser=1")
    ).toBe("https://youtu.be/abc?openExternalBrowser=1");
    expect(
      withOpenExternalBrowser("https://youtu.be/abc?openExternalBrowser=1#t")
    ).toBe("https://youtu.be/abc?openExternalBrowser=1#t");
  });

  it("URL として解釈できなければそのまま返す", () => {
    expect(withOpenExternalBrowser("not a url")).toBe("not a url");
  });
});
