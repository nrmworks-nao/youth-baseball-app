import { describe, expect, it } from "vitest";
import {
  MISSING_REUSE_MS,
  SHARED_SIGNED_URL_REFRESH_MARGIN_MS,
  decideSharedSignedUrl,
  isNewerVersion,
  newerVersion,
  toAvatarCacheKey,
  type SharedSignedUrlRow,
} from "./shared-signed-urls";

const BASE = "https://example.supabase.co/storage/v1/object/public";
const HOUR = 60 * 60 * 1000;

describe("toAvatarCacheKey", () => {
  it("avatars の保存済み URL から、パスと版（?t=）を求める", () => {
    expect(toAvatarCacheKey(`${BASE}/avatars/team1/player1.jpg?t=123`)).toEqual(
      { path: "team1/player1.jpg", version: "123" }
    );
    // サムネイルも同じ ?t= の版
    expect(
      toAvatarCacheKey(`${BASE}/avatars/team1/player1.jpg-thumb.webp?t=123`)
    ).toEqual({ path: "team1/player1.jpg-thumb.webp", version: "123" });
  });

  it("写真を差し替えて ?t= が変わっても同じパス（版だけが変わる）", () => {
    const before = toAvatarCacheKey(`${BASE}/avatars/team1/player1.jpg?t=1`);
    const after = toAvatarCacheKey(`${BASE}/avatars/team1/player1.jpg?t=2`);
    expect(before?.path).toBe(after?.path);
    expect(before?.version).toBe("1");
    expect(after?.version).toBe("2");
  });

  it("?t= がなければ版は空文字（t 以外のクエリは無視する）", () => {
    expect(toAvatarCacheKey(`${BASE}/avatars/team1/p.jpg`)?.version).toBe("");
    expect(toAvatarCacheKey(`${BASE}/avatars/team1/p.jpg?x=1`)?.version).toBe(
      ""
    );
  });

  it("avatars 以外のバケット・外部 URL・チーム ID のないパスは null", () => {
    expect(toAvatarCacheKey(`${BASE}/albums/team1/a.jpg`)).toBeNull();
    expect(
      toAvatarCacheKey(`${BASE}/team-assets/team1/players/p.jpg`)
    ).toBeNull();
    expect(toAvatarCacheKey("https://profile.line-scdn.net/abc")).toBeNull();
    expect(toAvatarCacheKey(`${BASE}/avatars/p.jpg`)).toBeNull();
  });
});

describe("isNewerVersion / newerVersion", () => {
  it("?t= は数値（登録時刻のミリ秒）として比べる", () => {
    expect(isNewerVersion("1792799336127", "1791792427518")).toBe(true);
    expect(isNewerVersion("1791792427518", "1792799336127")).toBe(false);
    expect(isNewerVersion("10", "9")).toBe(true);
    expect(isNewerVersion("5", "5")).toBe(false);
    expect(newerVersion("9", "10")).toBe("10");
    expect(newerVersion("10", "9")).toBe("10");
  });

  it("数値でない版は、異なれば新しいとみなす（同じなら新しくない）", () => {
    expect(isNewerVersion("abc", "")).toBe(true);
    expect(isNewerVersion("", "123")).toBe(true);
    expect(isNewerVersion("", "")).toBe(false);
  });
});

describe("decideSharedSignedUrl", () => {
  const now = Date.parse("2026-10-20T00:00:00Z");
  const row = (overrides: Partial<SharedSignedUrlRow>): SharedSignedUrlRow => ({
    path: "team1/p.jpg",
    version: "1",
    signed_url:
      "https://example.supabase.co/storage/v1/object/sign/avatars/team1/p.jpg?token=x",
    expires_at: new Date(now + 10 * HOUR).toISOString(),
    has_entry: true,
    ...overrides,
  });

  it("関数が行を返さない（見てはいけない）パスは返さない（ない扱い）", () => {
    expect(decideSharedSignedUrl(undefined, "1", now)).toEqual({
      kind: "missing",
      reuseForMs: MISSING_REUSE_MS,
    });
  });

  it("保存済みで有効期限が 2 時間より多く残っていればそのまま返す（作り直す時刻まで使える）", () => {
    expect(decideSharedSignedUrl(row({}), "1", now)).toEqual({
      kind: "signed",
      signedUrl: row({}).signed_url,
      reuseForMs: 10 * HOUR - SHARED_SIGNED_URL_REFRESH_MARGIN_MS,
    });
  });

  it("保存済みの行がない・有効期限の残りが 2 時間以下なら署名し直す", () => {
    expect(
      decideSharedSignedUrl(
        row({
          has_entry: false,
          version: null,
          signed_url: null,
          expires_at: null,
        }),
        "1",
        now
      )
    ).toEqual({ kind: "sign" });
    expect(
      decideSharedSignedUrl(
        row({
          expires_at: new Date(
            now + SHARED_SIGNED_URL_REFRESH_MARGIN_MS
          ).toISOString(),
        }),
        "1",
        now
      )
    ).toEqual({ kind: "sign" });
  });

  it("写真を差し替えた（求められた版の方が新しい）ときは、期限が残っていても署名し直す", () => {
    expect(decideSharedSignedUrl(row({}), "2", now)).toEqual({ kind: "sign" });
    // ファイルがない行も、新しい版なら探し直す（サムネイルを作った後の写真など）
    expect(decideSharedSignedUrl(row({ signed_url: null }), "2", now)).toEqual({
      kind: "sign",
    });
  });

  it("保存済みの版の方が新しい（古い URL で問い合わせた）ときは、保存済みの URL をそのまま返す", () => {
    expect(decideSharedSignedUrl(row({ version: "2" }), "1", now)).toEqual({
      kind: "signed",
      signedUrl: row({}).signed_url,
      reuseForMs: 10 * HOUR - SHARED_SIGNED_URL_REFRESH_MARGIN_MS,
    });
  });

  it("ファイルがない行は覚えている期限まではない扱い、過ぎたら署名し直す", () => {
    const missingRow = row({
      signed_url: null,
      expires_at: new Date(now + 30 * 60 * 1000).toISOString(),
    });
    expect(decideSharedSignedUrl(missingRow, "1", now)).toEqual({
      kind: "missing",
      reuseForMs: 30 * 60 * 1000,
    });
    expect(
      decideSharedSignedUrl(missingRow, "1", now + 31 * 60 * 1000)
    ).toEqual({
      kind: "sign",
    });
  });
});
