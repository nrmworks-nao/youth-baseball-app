import { describe, expect, it, vi } from "vitest";
import type { JwtPayload } from "@supabase/supabase-js";
import { claimsToUser, createAuthUserReader, type ClaimsSource } from "./auth-claims";

const claims = (overrides: Partial<JwtPayload> = {}): JwtPayload =>
  ({
    iss: "https://example.supabase.co/auth/v1",
    sub: "u1",
    aud: "authenticated",
    exp: 2000000000,
    iat: 1000000000,
    role: "authenticated",
    aal: "aal1",
    session_id: "s1",
    email: "a@example.com",
    user_metadata: { display_name: "山田" },
    ...overrides,
  }) as JwtPayload;

describe("claimsToUser", () => {
  it("ログインしたユーザーのトークンから ID・メール・表示名を取り出す", () => {
    expect(claimsToUser(claims())).toEqual({ id: "u1", email: "a@example.com", displayName: "山田" });
  });

  it("anon キーなど、ログインしたユーザー以外のトークンは受け付けない", () => {
    expect(claimsToUser(claims({ role: "anon" }))).toBeNull();
    expect(claimsToUser(claims({ role: "service_role" }))).toBeNull();
    expect(claimsToUser(claims({ sub: "" }))).toBeNull();
    expect(claimsToUser(null)).toBeNull();
  });

  it("メール・表示名がなければ null", () => {
    expect(claimsToUser(claims({ email: "", user_metadata: {} }))).toEqual({
      id: "u1",
      email: null,
      displayName: null,
    });
  });
});

describe("createAuthUserReader", () => {
  it("同時に呼ばれた分は 1 回の getClaims にまとめる（/auth/v1/user は使わない）", async () => {
    const getClaims = vi.fn(async () => ({ data: { claims: claims() }, error: null }));
    const read = createAuthUserReader(() => ({ getClaims }) as ClaimsSource);
    const [a, b, c] = await Promise.all([read(), read(), read()]);
    expect(getClaims).toHaveBeenCalledTimes(1);
    expect([a?.id, b?.id, c?.id]).toEqual(["u1", "u1", "u1"]);
    // 終わったあとの呼び出しは改めて検証する（トークンの更新・ログアウトに追従する）
    await read();
    expect(getClaims).toHaveBeenCalledTimes(2);
  });

  it("未ログイン・検証失敗・例外は null", async () => {
    const results = await Promise.all([
      createAuthUserReader(() => ({ getClaims: async () => ({ data: null, error: null }) }))(),
      createAuthUserReader(() => ({
        getClaims: async () => ({ data: null, error: new Error("Invalid JWT signature") }),
      }))(),
      createAuthUserReader(() => ({
        getClaims: async () => Promise.reject(new Error("network")),
      }))(),
    ]);
    expect(results).toEqual([null, null, null]);
  });
});
