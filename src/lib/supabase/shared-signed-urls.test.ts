import { describe, expect, it } from "vitest";
import {
  MISSING_REUSE_MS,
  SHARED_SIGNED_URL_REFRESH_MARGIN_MS,
  decideSharedSignedUrl,
  toAvatarCacheKey,
  type SharedSignedUrlRow,
} from "./shared-signed-urls";

const BASE = "https://example.supabase.co/storage/v1/object/public";
const HOUR = 60 * 60 * 1000;

describe("toAvatarCacheKey", () => {
  it("avatars の保存済み URL から、パスと ?t= を含むキーを求める", () => {
    expect(toAvatarCacheKey(`${BASE}/avatars/team1/player1.jpg?t=123`)).toEqual(
      {
        path: "team1/player1.jpg",
        cacheKey: "team1/player1.jpg?t=123",
      }
    );
    // サムネイルも同じ ?t= のキー
    expect(
      toAvatarCacheKey(`${BASE}/avatars/team1/player1.jpg-thumb.webp?t=123`)
    ).toEqual({
      path: "team1/player1.jpg-thumb.webp",
      cacheKey: "team1/player1.jpg-thumb.webp?t=123",
    });
  });

  it("写真を差し替えて ?t= が変わると別のキーになる", () => {
    const before = toAvatarCacheKey(`${BASE}/avatars/team1/player1.jpg?t=1`);
    const after = toAvatarCacheKey(`${BASE}/avatars/team1/player1.jpg?t=2`);
    expect(before?.path).toBe(after?.path);
    expect(before?.cacheKey).not.toBe(after?.cacheKey);
  });

  it("?t= がなければパスだけをキーにする（t 以外のクエリは無視する）", () => {
    expect(toAvatarCacheKey(`${BASE}/avatars/team1/p.jpg`)?.cacheKey).toBe(
      "team1/p.jpg"
    );
    expect(toAvatarCacheKey(`${BASE}/avatars/team1/p.jpg?x=1`)?.cacheKey).toBe(
      "team1/p.jpg"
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

describe("decideSharedSignedUrl", () => {
  const now = Date.parse("2026-10-20T00:00:00Z");
  const row = (overrides: Partial<SharedSignedUrlRow>): SharedSignedUrlRow => ({
    cache_key: "team1/p.jpg?t=1",
    allowed: true,
    signed_url:
      "https://example.supabase.co/storage/v1/object/sign/avatars/team1/p.jpg?token=x",
    expires_at: new Date(now + 10 * HOUR).toISOString(),
    has_entry: true,
    ...overrides,
  });

  it("見てはいけないパスは保存済みの行があっても返さない（ない扱い）", () => {
    expect(decideSharedSignedUrl(row({ allowed: false }), now)).toEqual({
      kind: "missing",
      reuseForMs: MISSING_REUSE_MS,
    });
  });

  it("保存済みで有効期限が 2 時間より多く残っていればそのまま返す（作り直す時刻まで使える）", () => {
    expect(decideSharedSignedUrl(row({}), now)).toEqual({
      kind: "signed",
      signedUrl: row({}).signed_url,
      reuseForMs: 10 * HOUR - SHARED_SIGNED_URL_REFRESH_MARGIN_MS,
    });
  });

  it("保存済みの行がない・有効期限の残りが 2 時間以下なら署名し直す", () => {
    expect(
      decideSharedSignedUrl(
        row({ has_entry: false, signed_url: null, expires_at: null }),
        now
      )
    ).toEqual({
      kind: "sign",
    });
    expect(
      decideSharedSignedUrl(
        row({
          expires_at: new Date(
            now + SHARED_SIGNED_URL_REFRESH_MARGIN_MS
          ).toISOString(),
        }),
        now
      )
    ).toEqual({ kind: "sign" });
  });

  it("ファイルがない行は覚えている期限まではない扱い、過ぎたら署名し直す", () => {
    const missingRow = row({
      signed_url: null,
      expires_at: new Date(now + 30 * 60 * 1000).toISOString(),
    });
    expect(decideSharedSignedUrl(missingRow, now)).toEqual({
      kind: "missing",
      reuseForMs: 30 * 60 * 1000,
    });
    expect(decideSharedSignedUrl(missingRow, now + 31 * 60 * 1000)).toEqual({
      kind: "sign",
    });
  });
});
