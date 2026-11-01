import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMock = vi.fn();

vi.mock("@/lib/supabase/client", () => ({
  supabase: { rpc: (...args: unknown[]) => rpcMock(...args) },
}));

import { getUnreadCounts, toUnreadCounts } from "./unread-counts";

describe("toUnreadCounts", () => {
  it("通知・連絡の件数を返す", () => {
    expect(toUnreadCounts({ notifications: 3, posts: 12 })).toEqual({
      notifications: 3,
      posts: 12,
    });
  });

  it("値がないか数でなければ 0", () => {
    expect(toUnreadCounts(null)).toEqual({ notifications: 0, posts: 0 });
    expect(toUnreadCounts({ notifications: "2", posts: -1 })).toEqual({
      notifications: 0,
      posts: 0,
    });
  });
});

describe("getUnreadCounts", () => {
  beforeEach(() => {
    rpcMock.mockReset();
  });

  it("get_unread_counts をチーム ID を渡して 1 回だけ呼ぶ", async () => {
    rpcMock.mockResolvedValue({
      data: { notifications: 1, posts: 2 },
      error: null,
    });
    await expect(getUnreadCounts("team-1")).resolves.toEqual({
      notifications: 1,
      posts: 2,
    });
    expect(rpcMock).toHaveBeenCalledTimes(1);
    expect(rpcMock).toHaveBeenCalledWith("get_unread_counts", {
      p_team_id: "team-1",
    });
  });

  it("チームがなければ null を渡す", async () => {
    rpcMock.mockResolvedValue({
      data: { notifications: 4, posts: 0 },
      error: null,
    });
    await expect(getUnreadCounts(null)).resolves.toEqual({
      notifications: 4,
      posts: 0,
    });
    expect(rpcMock).toHaveBeenCalledWith("get_unread_counts", {
      p_team_id: null,
    });
  });

  it("エラーはそのまま投げる", async () => {
    const error = { message: "boom" };
    rpcMock.mockResolvedValue({ data: null, error });
    await expect(getUnreadCounts("team-1")).rejects.toBe(error);
  });
});
