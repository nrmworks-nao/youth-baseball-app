import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMock = vi.fn();
type AuthCallback = (
  event: string,
  session: { user: { id: string } } | null
) => void;
const authCallbacks: AuthCallback[] = [];

vi.mock("@/lib/supabase/client", () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpcMock(...args),
    auth: { onAuthStateChange: (cb: AuthCallback) => authCallbacks.push(cb) },
  },
}));

// ログイン状態の監視はブラウザでだけ行うため、window がある状態にする
vi.stubGlobal("window", { dispatchEvent: vi.fn() });
vi.stubGlobal("Event", class {});

import {
  getMyChildLinks,
  getMyContext,
  getMyMembershipInTeam,
  getMyMemberships,
  getMyProfile,
  invalidateMyChildren,
  invalidateMyProfile,
  toMyContext,
} from "./my-data";

const team = (id: string) => ({ id, name: `チーム${id}` });
const response = (userId: string, overrides: Record<string, unknown> = {}) => ({
  user_id: userId,
  memberships: [
    { id: "m1", permission_group: "parent", is_admin: null, teams: team("t1") },
    {
      id: "m2",
      permission_group: "director",
      is_admin: true,
      teams: team("t2"),
    },
  ],
  profile: { id: userId, display_name: "保護者" },
  children: [
    {
      id: "c1",
      user_id: userId,
      player_id: "p1",
      team_id: "t1",
      relationship: "母",
      players: { id: "p1" },
      teams: { name: "チームt1" },
    },
  ],
  ...overrides,
});

function signIn(userId: string | null) {
  for (const cb of authCallbacks)
    cb("SIGNED_IN", userId ? { user: { id: userId } } : null);
}

beforeEach(() => {
  rpcMock.mockReset();
  invalidateMyChildren();
});

describe("toMyContext", () => {
  it("所属を useCurrentTeam と同じ形（is_admin の null は false）にする", () => {
    const ctx = toMyContext(response("u1") as never);
    expect(ctx.memberships).toEqual([
      {
        team: team("t1"),
        permission_group: "parent",
        is_admin: false,
        member_id: "m1",
      },
      {
        team: team("t2"),
        permission_group: "director",
        is_admin: true,
        member_id: "m2",
      },
    ]);
    expect(ctx.profile).toEqual({ id: "u1", display_name: "保護者" });
    expect(ctx.children).toHaveLength(1);
  });
});

describe("getMyContext", () => {
  it("所属・プロフィール・子供を get_my_context の 1 回で取得し、使い回す", async () => {
    rpcMock.mockResolvedValue({ data: response("u1"), error: null });
    const [memberships, profile, children] = await Promise.all([
      getMyMemberships("u1"),
      getMyProfile("u1"),
      getMyChildLinks("u1"),
    ]);
    expect(rpcMock).toHaveBeenCalledTimes(1);
    expect(rpcMock).toHaveBeenCalledWith("get_my_context");
    expect(memberships.map((m) => m.member_id)).toEqual(["m1", "m2"]);
    expect(profile.display_name).toBe("保護者");
    expect(children[0].player_id).toBe("p1");
    expect((await getMyMembershipInTeam("u1", "t2"))?.permission_group).toBe(
      "director"
    );
    expect(await getMyMembershipInTeam("u1", "t9")).toBeNull();
    expect(rpcMock).toHaveBeenCalledTimes(1);
  });

  it("fresh・プロフィール編集・子供の変更のあとは取り直す", async () => {
    rpcMock.mockResolvedValue({ data: response("u1"), error: null });
    await getMyContext("u1");
    await getMyContext("u1", { fresh: true });
    expect(rpcMock).toHaveBeenCalledTimes(2);
    invalidateMyProfile();
    await getMyProfile("u1");
    invalidateMyChildren();
    await getMyChildLinks("u1");
    expect(rpcMock).toHaveBeenCalledTimes(4);
  });

  it("別のユーザーでログインしたら前のユーザーの結果を捨てる", async () => {
    rpcMock.mockResolvedValue({ data: response("u1"), error: null });
    signIn("u1");
    await getMyContext("u1");
    signIn("u2");
    rpcMock.mockResolvedValue({ data: response("u2"), error: null });
    await getMyContext("u1").catch(() => undefined);
    expect(rpcMock).toHaveBeenCalledTimes(2);
  });

  it("取得したユーザーがキーのユーザーと違えば使わない（取得中のログイン切り替え）", async () => {
    rpcMock.mockResolvedValue({ data: response("u2"), error: null });
    await expect(getMyContext("u1")).rejects.toThrow();
    rpcMock.mockResolvedValue({ data: response("u1"), error: null });
    await expect(getMyContext("u1")).resolves.toBeTruthy();
  });

  it("プロフィールの行がなければ以前の .single() と同じくエラー", async () => {
    rpcMock.mockResolvedValue({
      data: response("u1", { profile: null }),
      error: null,
    });
    await expect(getMyProfile("u1")).rejects.toMatchObject({
      code: "PGRST116",
    });
  });
});
