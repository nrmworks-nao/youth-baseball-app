import { describe, expect, it, vi } from "vitest";
import type { Session } from "@supabase/supabase-js";
import { createAuthUserStore, type AuthUserSource } from "./auth-user-store";

function session(userId: string): Session {
  return { user: { id: userId } } as unknown as Session;
}

/** getSession の結果と onAuthStateChange の発火を操作できる偽物 */
function fakeSource(initial: { session: Session | null; error?: unknown } | Promise<never>) {
  let callback: ((event: string, s: Session | null) => void) | null = null;
  const unsubscribe = vi.fn();
  const source: AuthUserSource = {
    getSession: vi.fn(() =>
      initial instanceof Promise
        ? initial
        : Promise.resolve({ data: { session: initial.session }, error: initial.error ?? null })
    ),
    onAuthStateChange: vi.fn((cb) => {
      callback = cb;
      return { data: { subscription: { unsubscribe } } };
    }),
  };
  return { source, emit: (event: string, s: Session | null) => callback?.(event, s) };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("createAuthUserStore", () => {
  it("購読者が何人いても getSession は 1 回だけ（getUser は使わない）", async () => {
    const { source } = fakeSource({ session: session("u1") });
    const store = createAuthUserStore(() => source);
    expect(store.getSnapshot()).toEqual({ userId: null, isLoading: true });
    store.subscribe(() => {});
    store.subscribe(() => {});
    store.subscribe(() => {});
    await flush();
    expect(source.getSession).toHaveBeenCalledTimes(1);
    expect(source.onAuthStateChange).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).toEqual({ userId: "u1", isLoading: false });
  });

  it("購読されるまでは何もしない", () => {
    const { source } = fakeSource({ session: session("u1") });
    createAuthUserStore(() => source);
    expect(source.getSession).not.toHaveBeenCalled();
  });

  it("未ログインなら userId は null で確認済み", async () => {
    const { source } = fakeSource({ session: null });
    const store = createAuthUserStore(() => source);
    store.subscribe(() => {});
    await flush();
    expect(store.getSnapshot()).toEqual({ userId: null, isLoading: false });
  });

  it("ログアウト・別ユーザーでのログインに追従し、購読者に知らせる", async () => {
    const { source, emit } = fakeSource({ session: session("u1") });
    const store = createAuthUserStore(() => source);
    const listener = vi.fn();
    store.subscribe(listener);
    await flush();
    expect(listener).toHaveBeenCalledTimes(1);

    emit("SIGNED_OUT", null);
    expect(store.getSnapshot()).toEqual({ userId: null, isLoading: false });
    emit("SIGNED_IN", session("u2"));
    expect(store.getSnapshot()).toEqual({ userId: "u2", isLoading: false });
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("同じユーザーのトークン更新では知らせない（スナップショットも同じ参照）", async () => {
    const { source, emit } = fakeSource({ session: session("u1") });
    const store = createAuthUserStore(() => source);
    const listener = vi.fn();
    store.subscribe(listener);
    await flush();
    const snapshot = store.getSnapshot();
    emit("TOKEN_REFRESHED", session("u1"));
    emit("INITIAL_SESSION", session("u1"));
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).toBe(snapshot);
  });

  it("getSession がエラー（通信失敗など）のときは未ログイン扱いにせず確認中のまま", async () => {
    const { source, emit } = fakeSource({ session: null, error: new Error("network") });
    const store = createAuthUserStore(() => source);
    store.subscribe(() => {});
    await flush();
    expect(store.getSnapshot()).toEqual({ userId: null, isLoading: true });
    emit("TOKEN_REFRESHED", session("u1"));
    expect(store.getSnapshot()).toEqual({ userId: "u1", isLoading: false });
  });

  it("購読解除した購読者には知らせない", async () => {
    const { source, emit } = fakeSource({ session: session("u1") });
    const store = createAuthUserStore(() => source);
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    await flush();
    unsubscribe();
    emit("SIGNED_OUT", null);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
