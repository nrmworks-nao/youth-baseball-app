import { describe, expect, it, vi } from "vitest";
import { createCachedImageUrlsResolver, type ImageUrlsSigner } from "./signed-url-cache";

const LIFETIME_MS = 60 * 60 * 1000;
const MARGIN_MS = 10 * 60 * 1000;

/** 呼ばれるたびに別の署名URLを返す偽物（count 番目の署名であることが URL で分かる） */
function createSigner(missing: string[] = []) {
  let count = 0;
  const signer = vi.fn<ImageUrlsSigner>(async (urls) => {
    count += 1;
    const resolved: Record<string, string> = {};
    for (const url of urls) {
      if (url.startsWith("ext:")) resolved[url] = url;
      else if (!missing.includes(url)) resolved[url] = `signed${count}:${url}`;
    }
    return { resolved, missing: urls.filter((u) => missing.includes(u)) };
  });
  return signer;
}

function setup(missing: string[] = []) {
  let now = 0;
  const signer = createSigner(missing);
  const resolver = createCachedImageUrlsResolver(signer, {
    isCacheable: (url) => !url.startsWith("ext:"),
    lifetimeMs: LIFETIME_MS,
    reuseMarginMs: MARGIN_MS,
    now: () => now,
  });
  return { signer, resolver, advance: (ms: number) => (now += ms) };
}

describe("createCachedImageUrlsResolver", () => {
  it("有効期限の手前までは同じ署名URLを返し、問い合わせない", async () => {
    const { signer, resolver, advance } = setup();
    const first = await resolver(["a", "b"]);
    advance(LIFETIME_MS - MARGIN_MS - 1);
    const second = await resolver(["a", "b"]);
    expect(second).toEqual(first);
    expect(signer).toHaveBeenCalledTimes(1);
  });

  it("有効期限までの残りが余裕を切ったら署名し直す", async () => {
    const { signer, resolver, advance } = setup();
    await resolver(["a"]);
    advance(LIFETIME_MS - MARGIN_MS);
    const map = await resolver(["a"]);
    expect(map).toEqual({ a: "signed2:a" });
    expect(signer).toHaveBeenCalledTimes(2);
  });

  it("キャッシュにない URL だけを問い合わせる", async () => {
    const { signer, resolver } = setup();
    await resolver(["a"]);
    const map = await resolver(["a", "b"]);
    expect(signer.mock.calls[1][0]).toEqual(["b"]);
    expect(map).toEqual({ a: "signed1:a", b: "signed2:b" });
  });

  it("ファイルがない URL も覚え、期限内は問い合わせずに結果から外す", async () => {
    const { signer, resolver } = setup(["thumb"]);
    expect(await resolver(["a", "thumb"])).toEqual({ a: "signed1:a" });
    expect(await resolver(["thumb"])).toEqual({});
    expect(signer).toHaveBeenCalledTimes(1);
  });

  it("問い合わせが失敗した URL は覚えず、次の解決で問い合わせ直す", async () => {
    const { signer, resolver } = setup();
    signer.mockResolvedValueOnce({ resolved: {}, missing: [] });
    expect(await resolver(["a"])).toEqual({});
    expect(await resolver(["a"])).toEqual({ a: "signed1:a" });
    expect(signer).toHaveBeenCalledTimes(2);
  });

  it("キャッシュ対象外の URL は毎回 signer に渡す", async () => {
    const { signer, resolver } = setup();
    await resolver(["ext:x"]);
    expect(await resolver(["ext:x"])).toEqual({ "ext:x": "ext:x" });
    expect(signer).toHaveBeenCalledTimes(2);
  });

  it("キー（?t= の違い）が変われば別の写真として署名する", async () => {
    const { resolver } = setup();
    await resolver(["a?t=1"]);
    expect(await resolver(["a?t=2"])).toEqual({ "a?t=2": "signed2:a?t=2" });
  });

  it("clear() の後は署名し直す", async () => {
    const { signer, resolver } = setup();
    await resolver(["a"]);
    resolver.clear();
    expect(await resolver(["a"])).toEqual({ a: "signed2:a" });
    expect(signer).toHaveBeenCalledTimes(2);
  });

  it("signer が再利用期間（reuseForMs）を返した URL は、その期間だけ同じ URL を使う", async () => {
    let now = 0;
    let count = 0;
    const signer = vi.fn<ImageUrlsSigner>(async (urls) => {
      count += 1;
      return {
        resolved: Object.fromEntries(urls.filter((u) => u !== "gone").map((u) => [u, `shared${count}:${u}`])),
        missing: urls.filter((u) => u === "gone"),
        reuseForMs: Object.fromEntries(urls.map((u) => [u, u === "gone" ? 5000 : 3 * LIFETIME_MS])),
      };
    });
    const resolver = createCachedImageUrlsResolver(signer, {
      isCacheable: () => true,
      lifetimeMs: LIFETIME_MS,
      reuseMarginMs: MARGIN_MS,
      now: () => now,
    });
    await resolver(["a", "gone"]);
    // 自分で署名したときの期間（LIFETIME_MS - MARGIN_MS）を過ぎても、サーバーが決めた期間内なら問い合わせない
    now = 2 * LIFETIME_MS;
    expect(await resolver(["a"])).toEqual({ a: "shared1:a" });
    expect(signer).toHaveBeenCalledTimes(1);
    // 「ない」の期間（5 秒）を過ぎたら問い合わせ直す
    expect(await resolver(["gone"])).toEqual({});
    expect(signer).toHaveBeenCalledTimes(2);
    // 期間を過ぎたら新しい URL
    now = 3 * LIFETIME_MS;
    expect(await resolver(["a"])).toEqual({ a: "shared3:a" });
  });
});
