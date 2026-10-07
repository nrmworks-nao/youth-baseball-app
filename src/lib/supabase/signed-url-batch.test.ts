import { describe, expect, it, vi } from "vitest";
import { createBatchedImageUrlsResolver } from "./signed-url-batch";

describe("createBatchedImageUrlsResolver", () => {
  it("同じタスクの間の要求を 1 回の問い合わせにまとめ、重複した URL は 1 回だけ渡す", async () => {
    const resolver = vi.fn(async (urls: string[]) =>
      Object.fromEntries(urls.map((u) => [u, `signed:${u}`]))
    );
    const batched = createBatchedImageUrlsResolver(resolver);

    const [a, b, c] = await Promise.all([
      batched(["u1", "u2"]),
      batched(["u2", "u3"]),
      batched(["u4"]),
    ]);

    expect(resolver).toHaveBeenCalledTimes(1);
    expect(resolver.mock.calls[0][0]).toEqual(["u1", "u2", "u3", "u4"]);
    // 各要求には自分が渡した URL の分だけを返す
    expect(a).toEqual({ u1: "signed:u1", u2: "signed:u2" });
    expect(b).toEqual({ u2: "signed:u2", u3: "signed:u3" });
    expect(c).toEqual({ u4: "signed:u4" });
  });

  it("解決できなかった URL（ファイルがないサムネイルなど）はキーを含めない", async () => {
    const batched = createBatchedImageUrlsResolver(async () => ({ u1: "signed:u1" }));
    await expect(batched(["u1", "missing"])).resolves.toEqual({ u1: "signed:u1" });
  });

  it("別のタスクで呼ばれた要求は別の問い合わせになる", async () => {
    const resolver = vi.fn(async (urls: string[]) =>
      Object.fromEntries(urls.map((u) => [u, u]))
    );
    const batched = createBatchedImageUrlsResolver(resolver);
    await batched(["u1"]);
    await batched(["u2"]);
    expect(resolver).toHaveBeenCalledTimes(2);
  });

  it("空の要求は問い合わせない", async () => {
    const resolver = vi.fn(async () => ({}));
    const batched = createBatchedImageUrlsResolver(resolver);
    await expect(batched([])).resolves.toEqual({});
    expect(resolver).not.toHaveBeenCalled();
  });

  it("問い合わせが失敗したら、まとめた要求すべてを失敗にする", async () => {
    const batched = createBatchedImageUrlsResolver(async () => {
      throw new Error("network");
    });
    const results = await Promise.allSettled([batched(["u1"]), batched(["u2"])]);
    expect(results.map((r) => r.status)).toEqual(["rejected", "rejected"]);
  });
});
