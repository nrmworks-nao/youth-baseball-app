import { describe, expect, it } from "vitest";
import {
  AVATAR_THUMBNAIL_QUALITY,
  computeAvatarThumbnailSize,
  encodeAvatarThumbnail,
  getAvatarThumbnailPath,
  getAvatarThumbnailUrl,
  isAvatarThumbnailPath,
  type CanvasEncoder,
} from "./avatar-thumbnail";

const BASE = "https://example.supabase.co/storage/v1/object/public";
const TEAM = "7e570000-0000-4000-8000-000000000001";
const PLAYER = "620fa147-e41e-46e7-ac9d-98f7319b1882";

describe("getAvatarThumbnailPath", () => {
  it("元のファイル名（拡張子込み）の後ろに -thumb.webp を付ける", () => {
    expect(getAvatarThumbnailPath(`${TEAM}/${PLAYER}.jpg`)).toBe(
      `${TEAM}/${PLAYER}.jpg-thumb.webp`
    );
    expect(getAvatarThumbnailPath(`${TEAM}/${PLAYER}-card.jpg`)).toBe(
      `${TEAM}/${PLAYER}-card.jpg-thumb.webp`
    );
  });

  it("PNG と JPEG の写真で別のサムネイルになる", () => {
    expect(getAvatarThumbnailPath(`${TEAM}/${PLAYER}.png`)).not.toBe(
      getAvatarThumbnailPath(`${TEAM}/${PLAYER}.jpg`)
    );
  });

  it("2階層目の最初の「.」より前は playerId のまま（Storage RLS の判定と一致）", () => {
    const name = getAvatarThumbnailPath(`${TEAM}/${PLAYER}.jpg`).split("/")[1];
    expect(name.split(".")[0]).toBe(PLAYER);
  });
});

describe("isAvatarThumbnailPath", () => {
  it("サムネイルだけを判定する", () => {
    expect(isAvatarThumbnailPath(`${TEAM}/${PLAYER}.jpg-thumb.webp`)).toBe(true);
    expect(isAvatarThumbnailPath(`${TEAM}/${PLAYER}.jpg`)).toBe(false);
    expect(isAvatarThumbnailPath(`${TEAM}/${PLAYER}-card.jpg`)).toBe(false);
  });
});

describe("getAvatarThumbnailUrl", () => {
  it("avatars の URL はサムネイルの URL にし、?t=（登録時刻）を残す", () => {
    expect(getAvatarThumbnailUrl(`${BASE}/avatars/${TEAM}/${PLAYER}.jpg?t=1759700000000`)).toBe(
      `${BASE}/avatars/${TEAM}/${PLAYER}.jpg-thumb.webp?t=1759700000000`
    );
  });

  it("?t= がなくても決められる", () => {
    expect(getAvatarThumbnailUrl(`${BASE}/avatars/${TEAM}/${PLAYER}.png`)).toBe(
      `${BASE}/avatars/${TEAM}/${PLAYER}.png-thumb.webp`
    );
  });

  it("差し替えで ?t= が変わるとサムネイルの URL も変わる", () => {
    const before = getAvatarThumbnailUrl(`${BASE}/avatars/${TEAM}/${PLAYER}.jpg?t=1`);
    const after = getAvatarThumbnailUrl(`${BASE}/avatars/${TEAM}/${PLAYER}.jpg?t=2`);
    expect(before).not.toBe(after);
  });

  it("avatars 以外・外部 URL・署名URL・空は null（元の写真をそのまま使う）", () => {
    expect(getAvatarThumbnailUrl(`${BASE}/team-assets/${TEAM}/players/a.jpg`)).toBeNull();
    expect(getAvatarThumbnailUrl("https://profile.line-scdn.net/abc")).toBeNull();
    expect(
      getAvatarThumbnailUrl(
        `https://example.supabase.co/storage/v1/object/sign/avatars/${TEAM}/${PLAYER}.jpg?token=x`
      )
    ).toBeNull();
    expect(getAvatarThumbnailUrl(null)).toBeNull();
    expect(getAvatarThumbnailUrl(undefined)).toBeNull();
    expect(getAvatarThumbnailUrl("")).toBeNull();
  });

  it("サムネイル自体・フォルダの URL は null", () => {
    expect(getAvatarThumbnailUrl(`${BASE}/avatars/${TEAM}/${PLAYER}.jpg-thumb.webp?t=1`)).toBeNull();
    expect(getAvatarThumbnailUrl(`${BASE}/avatars/${TEAM}/`)).toBeNull();
    expect(getAvatarThumbnailUrl(`${BASE}/avatars/${PLAYER}.jpg`)).toBeNull();
  });
});

describe("computeAvatarThumbnailSize", () => {
  it("長い辺を 320px にする（横長）", () => {
    expect(computeAvatarThumbnailSize(4000, 3000)).toEqual({ width: 320, height: 240 });
  });

  it("長い辺を 320px にする（縦長・正方形）", () => {
    expect(computeAvatarThumbnailSize(1200, 1800)).toEqual({ width: 213, height: 320 });
    expect(computeAvatarThumbnailSize(800, 800)).toEqual({ width: 320, height: 320 });
  });

  it("320px 以下の写真は縮小も拡大もしない", () => {
    expect(computeAvatarThumbnailSize(320, 200)).toEqual({ width: 320, height: 200 });
    expect(computeAvatarThumbnailSize(100, 150)).toEqual({ width: 100, height: 150 });
  });

  it("極端に細長い写真でも 1px 未満にしない", () => {
    expect(computeAvatarThumbnailSize(10000, 5)).toEqual({ width: 320, height: 1 });
  });

  it("サイズが読み取れないときは例外", () => {
    expect(() => computeAvatarThumbnailSize(0, 100)).toThrow();
    expect(() => computeAvatarThumbnailSize(Number.NaN, 100)).toThrow();
  });
});

describe("encodeAvatarThumbnail", () => {
  /** 指定した形式ごとに返す Blob を決めたエンコーダー（呼ばれた形式と画質を記録する） */
  function fakeEncoder(results: Record<string, Blob | null>) {
    const calls: { type: string; quality: number }[] = [];
    const encode: CanvasEncoder = async (type, quality) => {
      calls.push({ type, quality });
      return results[type] ?? null;
    };
    return { encode, calls };
  }

  it("WebP で書き出せるときは WebP（品質 0.8）", async () => {
    const webp = new Blob(["w"], { type: "image/webp" });
    const { encode, calls } = fakeEncoder({ "image/webp": webp });
    await expect(encodeAvatarThumbnail(encode)).resolves.toBe(webp);
    expect(calls).toEqual([{ type: "image/webp", quality: AVATAR_THUMBNAIL_QUALITY }]);
    expect(AVATAR_THUMBNAIL_QUALITY).toBe(0.8);
  });

  it("WebP 非対応で PNG が返るブラウザ（iOS Safari など）は JPEG にする", async () => {
    const jpeg = new Blob(["j"], { type: "image/jpeg" });
    const { encode, calls } = fakeEncoder({
      "image/webp": new Blob(["p"], { type: "image/png" }),
      "image/jpeg": jpeg,
    });
    await expect(encodeAvatarThumbnail(encode)).resolves.toBe(jpeg);
    expect(calls.map((c) => c.type)).toEqual(["image/webp", "image/jpeg"]);
  });

  it("WebP の書き出しが null のときも JPEG にする", async () => {
    const jpeg = new Blob(["j"], { type: "image/jpeg" });
    const { encode } = fakeEncoder({ "image/webp": null, "image/jpeg": jpeg });
    await expect(encodeAvatarThumbnail(encode)).resolves.toBe(jpeg);
  });

  it("どちらも書き出せないときは例外", async () => {
    const { encode } = fakeEncoder({});
    await expect(encodeAvatarThumbnail(encode)).rejects.toThrow();
  });
});
