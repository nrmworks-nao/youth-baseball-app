import { describe, expect, it, vi } from "vitest";
import { createSessionCache } from "./session-cache";

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("createSessionCache", () => {
  it("同じキーは 1 回だけ取得し、以後（画面の移動・別の部品）はその結果を使う", async () => {
    const cache = createSessionCache<string>({ ttlMs: 1000, now: () => 0 });
    const load = vi.fn(async () => "v1");
    const [a, b] = await Promise.all([cache.get("u1", load), cache.get("u1", load)]);
    expect(await cache.get("u1", load)).toBe("v1");
    expect([a, b]).toEqual(["v1", "v1"]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("キー（ユーザー）が違えば別に取得する", async () => {
    const cache = createSessionCache<string>({ ttlMs: 1000, now: () => 0 });
    await cache.get("u1", async () => "a");
    expect(await cache.get("u2", async () => "b")).toBe("b");
  });

  it("invalidate() のあとは取り直す（子供の追加・プロフィール編集のあと）", async () => {
    const cache = createSessionCache<string>({ ttlMs: 1000, now: () => 0 });
    await cache.get("u1", async () => "old");
    cache.invalidate();
    expect(await cache.get("u1", async () => "new")).toBe("new");
  });

  it("取得中に invalidate() されたら、その結果はキャッシュに残さない", async () => {
    const cache = createSessionCache<string>({ ttlMs: 1000, now: () => 0 });
    let resolve: (v: string) => void = () => {};
    const pending = cache.get("u1", () => new Promise<string>((r) => (resolve = r)));
    cache.invalidate();
    resolve("before-change");
    expect(await pending).toBe("before-change");
    expect(await cache.get("u1", async () => "after-change")).toBe("after-change");
  });

  it("失敗した結果は残さず、次に呼んだときに取り直す", async () => {
    const cache = createSessionCache<string>({ ttlMs: 1000, now: () => 0 });
    await expect(cache.get("u1", async () => Promise.reject(new Error("offline")))).rejects.toThrow(
      "offline"
    );
    await flush();
    expect(await cache.get("u1", async () => "ok")).toBe("ok");
  });

  it("ttlMs 以上たった結果は使わず取り直す", async () => {
    let now = 0;
    const cache = createSessionCache<string>({ ttlMs: 1000, now: () => now });
    await cache.get("u1", async () => "old");
    now = 999;
    expect(await cache.get("u1", async () => "new")).toBe("old");
    now = 1000;
    expect(await cache.get("u1", async () => "new")).toBe("new");
  });
});
