import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Team, TeamWithRole, PermissionGroup } from "@/types";
import {
  createCurrentTeamStore,
  REVALIDATE_AFTER_MS,
  type CurrentTeamStoreDeps,
} from "./current-team-store";

function membership(teamId: string, name: string, role: PermissionGroup = "director", isAdmin = true): TeamWithRole {
  return {
    team: { id: teamId, name } as Team,
    permission_group: role,
    is_admin: isAdmin,
    member_id: `m-${teamId}`,
  };
}

/** 偽の依存。session / memberships を書き換えて状況を作る */
function setup(options: { userId?: string | null; memberships?: Record<string, TeamWithRole[]>; storedTeamId?: string | null } = {}) {
  const state = {
    userId: options.userId === undefined ? "u1" : options.userId,
    sessionError: null as string | null,
    memberships: options.memberships ?? { u1: [membership("t1", "チーム1")] },
    fetchError: null as Error | null,
    storedTeamId: options.storedTeamId ?? null,
  };
  let authCallback: ((userId: string | null) => void) | null = null;
  const deps: CurrentTeamStoreDeps = {
    getSessionUserId: vi.fn(async () => ({ userId: state.userId, error: state.sessionError })),
    fetchMemberships: vi.fn(async (userId: string) => {
      if (state.fetchError) throw state.fetchError;
      // 毎回新しいオブジェクトを返す（実際の問い合わせと同じ）
      return JSON.parse(JSON.stringify(state.memberships[userId] ?? [])) as TeamWithRole[];
    }),
    getStoredTeamId: vi.fn(() => state.storedTeamId),
    setStoredTeamId: vi.fn((id: string) => {
      state.storedTeamId = id;
    }),
    redirectToLogin: vi.fn(),
    onAuthUserChange: vi.fn((cb) => {
      authCallback = cb;
    }),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    now: () => Date.now(),
    logError: vi.fn(),
  };
  const store = createCurrentTeamStore(deps);
  return { store, deps, state, emitAuth: (userId: string | null) => authCallback?.(userId) };
}

/** 部品の mount（購読 + ensureFresh）を n 個 */
function mount(store: ReturnType<typeof setup>["store"], n = 1) {
  const listener = vi.fn();
  for (let i = 0; i < n; i++) {
    store.subscribe(listener);
    store.ensureFresh();
  }
  return listener;
}

const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("createCurrentTeamStore", () => {
  it("使う部品が何個あっても問い合わせは1回だけで、全員に同じ結果を返す", async () => {
    const { store, deps } = setup();
    expect(store.getSnapshot().isLoading).toBe(true);
    const listener = mount(store, 7);
    await flush();
    expect(deps.fetchMemberships).toHaveBeenCalledTimes(1);
    expect(deps.getSessionUserId).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalled();
    const snap = store.getSnapshot();
    expect(snap.isLoading).toBe(false);
    expect(snap.currentTeam?.id).toBe("t1");
    expect(snap.currentMembership?.permission_group).toBe("director");
  });

  it("取得済みならあとから mount した部品（ページ）は待たずに結果を使え、すぐには問い合わせ直さない", async () => {
    const { store, deps } = setup();
    mount(store, 2); // レイアウト
    await flush();
    mount(store, 3); // レイアウトの確認が終わってから mount したページ
    expect(store.getSnapshot().isLoading).toBe(false);
    await flush();
    expect(deps.fetchMemberships).toHaveBeenCalledTimes(1);
  });

  it("画面の移動では取り直さず、REVALIDATE_AFTER_MS たってからの mount で裏で1回だけ取り直し、表示は読み込み中に戻さない", async () => {
    const { store, deps } = setup();
    mount(store);
    await flush();
    const before = store.getSnapshot();
    // 画面の移動（数秒〜数分後の mount）では取り直さない
    vi.advanceTimersByTime(REVALIDATE_AFTER_MS - 1);
    mount(store, 4);
    await flush();
    expect(deps.fetchMemberships).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    mount(store, 5);
    expect(store.getSnapshot().isLoading).toBe(false);
    await flush();
    expect(deps.fetchMemberships).toHaveBeenCalledTimes(2);
    // 中身が同じなら参照も同じ（currentTeam を依存に持つページの読み込みを二重に走らせない）
    expect(store.getSnapshot()).toBe(before);
  });

  it("チーム設定・権限の変更のあと refresh() で取り直し、変わった内容を反映する", async () => {
    const { store, state } = setup();
    mount(store);
    await flush();
    const before = store.getSnapshot();
    state.memberships.u1 = [membership("t1", "新しいチーム名", "coach", false)];
    store.refresh();
    await flush();
    const after = store.getSnapshot();
    expect(after).not.toBe(before);
    expect(after.currentTeam?.name).toBe("新しいチーム名");
    expect(after.currentMembership?.permission_group).toBe("coach");
    expect(after.currentMembership?.is_admin).toBe(false);
  });

  it("取得中に refresh() されたら、終わったあとにもう一度取り直す（変更前の結果のままにしない）", async () => {
    const { store, deps, state } = setup();
    mount(store);
    // 1回目の取得中に変更して refresh
    state.memberships.u1 = [membership("t1", "変更後")];
    store.refresh();
    await flush();
    await flush();
    expect(deps.fetchMemberships).toHaveBeenCalledTimes(2);
    expect(store.getSnapshot().currentTeam?.name).toBe("変更後");
  });

  it("保存してあるチームを現在のチームにする。なければ先頭のチームにして保存する", async () => {
    const teams = { u1: [membership("t1", "チーム1"), membership("t2", "チーム2", "parent", false)] };
    const a = setup({ memberships: teams, storedTeamId: "t2" });
    mount(a.store);
    await flush();
    expect(a.store.getSnapshot().currentTeam?.id).toBe("t2");
    expect(a.store.getSnapshot().currentMembership?.permission_group).toBe("parent");
    expect(a.store.getSnapshot().teams).toHaveLength(2);

    const b = setup({ memberships: teams, storedTeamId: "退団したチーム" });
    mount(b.store);
    await flush();
    expect(b.store.getSnapshot().currentTeam?.id).toBe("t1");
    expect(b.deps.setStoredTeamId).toHaveBeenCalledWith("t1");
  });

  it("保存してあるチームが変わったら（チームの切り替え）、取り直したときに反映する", async () => {
    const teams = { u1: [membership("t1", "チーム1"), membership("t2", "チーム2", "coach", false)] };
    const { store, state } = setup({ memberships: teams, storedTeamId: "t1" });
    mount(store);
    await flush();
    expect(store.getSnapshot().currentTeam?.id).toBe("t1");
    state.storedTeamId = "t2";
    store.refresh();
    await flush();
    expect(store.getSnapshot().currentTeam?.id).toBe("t2");
    expect(store.getSnapshot().currentMembership?.permission_group).toBe("coach");
  });

  it("別のユーザーでログインしたら、前のユーザーのチーム・権限を消して取り直す", async () => {
    const { store, state, emitAuth } = setup({
      memberships: { u1: [membership("t1", "監督のチーム")], u2: [membership("t9", "コーチのチーム", "coach", false)] },
    });
    mount(store);
    await flush();
    expect(store.getSnapshot().currentTeam?.name).toBe("監督のチーム");

    state.userId = "u2";
    emitAuth("u2");
    // 取り直しが終わるまで前のユーザーの情報は出さない
    expect(store.getSnapshot()).toEqual({ teams: [], currentTeam: null, currentMembership: null, isLoading: true });
    await flush();
    expect(store.getSnapshot().currentTeam?.name).toBe("コーチのチーム");
    expect(store.getSnapshot().currentMembership?.permission_group).toBe("coach");
  });

  it("ログアウトしたら前のユーザーの情報を消す（セッションがなければログイン画面へ）", async () => {
    const { store, state, deps, emitAuth } = setup();
    mount(store);
    await flush();
    state.userId = null;
    emitAuth(null);
    expect(store.getSnapshot().currentTeam).toBeNull();
    await vi.advanceTimersByTimeAsync(5000);
    expect(store.getSnapshot()).toEqual({ teams: [], currentTeam: null, currentMembership: null, isLoading: false });
    expect(deps.redirectToLogin).toHaveBeenCalledTimes(1);
  });

  it("同じユーザーのトークン更新などでは何もしない", async () => {
    const { store, deps, emitAuth } = setup();
    mount(store);
    await flush();
    const before = store.getSnapshot();
    emitAuth("u1");
    await flush();
    expect(store.getSnapshot()).toBe(before);
    expect(deps.fetchMemberships).toHaveBeenCalledTimes(1);
  });

  it("取り直しの途中でユーザーが変わったら、古い取得の結果は捨てる", async () => {
    const { store, state, deps, emitAuth } = setup({
      memberships: { u1: [membership("t1", "監督のチーム")], u2: [membership("t9", "コーチのチーム", "coach", false)] },
    });
    mount(store);
    await flush();
    // 取得に時間がかかる状態で取り直しを始める
    let release: () => void = () => {};
    (deps.fetchMemberships as ReturnType<typeof vi.fn>).mockImplementationOnce(
      () => new Promise((resolve) => (release = () => resolve([membership("t1", "監督のチーム")])))
    );
    store.refresh();
    await flush();
    state.userId = "u2";
    emitAuth("u2");
    await flush();
    release();
    await flush();
    expect(store.getSnapshot().currentTeam?.name).toBe("コーチのチーム");
  });

  it("通信エラーは前回の結果を保ったまま間隔を広げて再試行する", async () => {
    const { store, state, deps } = setup();
    mount(store);
    await flush();
    const before = store.getSnapshot();
    state.fetchError = new Error("network");
    store.refresh();
    await flush();
    expect(store.getSnapshot()).toBe(before);
    expect(deps.logError).toHaveBeenCalled();
    state.fetchError = null;
    await vi.advanceTimersByTimeAsync(1000);
    expect(deps.fetchMemberships).toHaveBeenCalledTimes(3);
    expect(store.getSnapshot()).toBe(before);
  });

  it("セッションが確立しないときは3回再試行してからログイン画面へ送る", async () => {
    const { store, deps } = setup({ userId: null });
    mount(store);
    await flush();
    expect(deps.redirectToLogin).not.toHaveBeenCalled();
    expect(store.getSnapshot().isLoading).toBe(true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(deps.getSessionUserId).toHaveBeenCalledTimes(4);
    expect(deps.redirectToLogin).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().isLoading).toBe(false);
  });

  it("所属が空なら（チーム作成直後）3回再試行してから空の結果を返す", async () => {
    const { store, deps } = setup({ memberships: { u1: [] } });
    mount(store);
    await flush();
    expect(store.getSnapshot().isLoading).toBe(true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(deps.fetchMemberships).toHaveBeenCalledTimes(4);
    expect(store.getSnapshot()).toEqual({ teams: [], currentTeam: null, currentMembership: null, isLoading: false });
  });

  it("起動時の最初の取得は共有の取得結果を使ってよく（fresh: false）、取り直し・空の再試行は必ず問い合わせる（fresh: true）", async () => {
    const { store, deps, state } = setup({ memberships: { u1: [] } });
    mount(store);
    await flush();
    // 所属が空 → 再試行（チーム作成直後のタイミング対策）
    state.memberships = { u1: [membership("t1", "チーム1")] };
    await vi.advanceTimersByTimeAsync(1000);
    expect(vi.mocked(deps.fetchMemberships).mock.calls.map((c) => c[1])).toEqual([
      { fresh: false },
      { fresh: true },
    ]);
    // 取得済みのユーザーの取り直し（refresh）
    store.refresh();
    await flush();
    expect(vi.mocked(deps.fetchMemberships).mock.calls.at(-1)?.[1]).toEqual({ fresh: true });
  });
});

