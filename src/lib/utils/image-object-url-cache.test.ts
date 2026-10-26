import { describe, expect, it, vi } from "vitest";
import { createImageObjectUrlCache } from "./image-object-url-cache";

function setup(maxEntries = 300) {
  let n = 0;
  const fetchImage = vi.fn(async (url: string) => {
    if (url.includes("fail")) throw new Error("404");
    return new Blob([url], { type: "image/webp" });
  });
  const revokeObjectURL = vi.fn();
  const cache = createImageObjectUrlCache({
    fetchImage,
    createObjectURL: () => `blob:${++n}`,
    revokeObjectURL,
    maxEntries,
  });
  return { cache, fetchImage, revokeObjectURL };
}

describe("createImageObjectUrlCache", () => {
  it("1 回目は取得して blob URL を返し、2 回目からは取得しない", async () => {
    const { cache, fetchImage } = setup();
    expect(cache.get("https://x/a")).toBeNull();
    expect(await cache.load("https://x/a", "https://x/a?token=1")).toBe(
      "blob:1"
    );
    expect(cache.get("https://x/a")).toBe("blob:1");
    expect(await cache.load("https://x/a", "https://x/a?token=1")).toBe(
      "blob:1"
    );
    expect(fetchImage).toHaveBeenCalledTimes(1);
  });

  it("同時に同じ URL を求められたら 1 回の取得にまとめる", async () => {
    const { cache, fetchImage } = setup();
    const [a, b] = await Promise.all([
      cache.load("https://x/a", "https://x/a?token=1"),
      cache.load("https://x/a", "https://x/a?token=1"),
    ]);
    expect(a).toBe("blob:1");
    expect(b).toBe("blob:1");
    expect(fetchImage).toHaveBeenCalledTimes(1);
  });

  it("取得に失敗した URL は null を返して覚え、取り直さない", async () => {
    const { cache, fetchImage } = setup();
    expect(
      await cache.load("https://x/fail", "https://x/fail?token=1")
    ).toBeNull();
    expect(cache.hasFailed("https://x/fail")).toBe(true);
    expect(cache.get("https://x/fail")).toBeNull();
    expect(
      await cache.load("https://x/fail", "https://x/fail?token=1")
    ).toBeNull();
    expect(fetchImage).toHaveBeenCalledTimes(1);
  });

  it("上限を超えたら一番長く使っていないものを捨てる（revoke する）", async () => {
    const { cache, revokeObjectURL } = setup(2);
    await cache.load("https://x/a", "https://x/a?token=1");
    await cache.load("https://x/b", "https://x/b?token=1");
    cache.get("https://x/a"); // a を使った → b が一番古い
    await cache.load("https://x/c", "https://x/c?token=1");
    expect(cache.get("https://x/b")).toBeNull();
    expect(cache.get("https://x/a")).toBe("blob:1");
    expect(cache.get("https://x/c")).toBe("blob:3");
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:2");
  });

  it("キーが同じなら、取得先の URL（署名URLのトークン）が変わっても取り直さない", async () => {
    const { cache, fetchImage } = setup();
    expect(
      await cache.load(
        "avatars/t/p.jpg-thumb.webp?t=1",
        "https://x/sign/p?token=a"
      )
    ).toBe("blob:1");
    expect(
      await cache.load(
        "avatars/t/p.jpg-thumb.webp?t=1",
        "https://x/sign/p?token=b"
      )
    ).toBe("blob:1");
    expect(fetchImage).toHaveBeenCalledTimes(1);
  });

  it("写真を差し替えて ?t= が変わったら（別のキー）新しい画像を取得する", async () => {
    const { cache, fetchImage } = setup();
    await cache.load(
      "avatars/t/p.jpg-thumb.webp?t=1",
      "https://x/sign/p?token=a"
    );
    expect(cache.get("avatars/t/p.jpg-thumb.webp?t=2")).toBeNull();
    expect(
      await cache.load(
        "avatars/t/p.jpg-thumb.webp?t=2",
        "https://x/sign/p?token=c"
      )
    ).toBe("blob:2");
    expect(fetchImage).toHaveBeenLastCalledWith("https://x/sign/p?token=c");
    expect(fetchImage).toHaveBeenCalledTimes(2);
  });

  it("clear() ですべて捨て、取得中だったものの結果も入れない", async () => {
    const { cache, revokeObjectURL } = setup();
    await cache.load("https://x/a", "https://x/a?token=1");
    await cache.load("https://x/fail", "https://x/fail?token=1");
    const inFlight = cache.load("https://x/b", "https://x/b?token=1");
    cache.clear();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:1");
    expect(cache.get("https://x/a")).toBeNull();
    expect(cache.hasFailed("https://x/fail")).toBe(false);
    expect(await inFlight).toBeNull();
    expect(cache.get("https://x/b")).toBeNull();
  });
});
