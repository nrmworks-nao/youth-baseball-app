import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMock = vi.fn();

vi.mock("@/lib/supabase/client", () => ({
  supabase: { rpc: (...args: unknown[]) => rpcMock(...args) },
}));

import {
  getCalendarData,
  toCalendarData,
  type CalendarDataResponse,
} from "./events";
import type { Event } from "@/types";

const row = (
  event_id: string,
  player_id: string | null,
  user_id: string | null,
  status = "present"
) => ({
  event_id,
  player_id,
  user_id,
  status,
});

describe("toCalendarData", () => {
  it("参加人数（同じ選手は 1 人）・父の人数・表示フィルタ用のイベント ID を以前と同じ数え方で求める", () => {
    const response: CalendarDataResponse = {
      events: [{ id: "e1" } as Event, { id: "e2" } as Event],
      attendances: [
        // 同じ選手を 2 人の保護者が回答 → 1 人
        row("e1", "p1", "mom"),
        row("e1", "p1", "dad"),
        row("e1", "p2", "other"),
        // 保護者自身の回答（父 2 人・母 1 人、同じ人の重複は 1 人）
        row("e1", null, "dad"),
        row("e1", null, "dad"),
        row("e1", null, "me"),
        row("e1", null, "coachDad"),
        row("e2", null, "mom", "attending"),
      ],
      father_user_ids: ["dad", "coachDad"],
    };
    const data = toCalendarData(response, "me", ["p2"]);
    expect(data.events.map((e) => e.id)).toEqual(["e1", "e2"]);
    expect(data.counts).toEqual({
      e1: { players: 2, parents: 4, fathers: 2 },
      e2: { players: 0, parents: 1, fathers: 0 },
    });
    expect([...data.myEventIds]).toEqual(["e1"]);
    expect([...data.childrenEventIds]).toEqual(["e1"]);
  });

  it("予定・出欠がなければ空", () => {
    const data = toCalendarData(
      { events: [], attendances: [], father_user_ids: [] },
      "me",
      []
    );
    expect(data).toEqual({
      events: [],
      counts: {},
      myEventIds: new Set(),
      childrenEventIds: new Set(),
    });
  });
});

describe("getCalendarData", () => {
  beforeEach(() => rpcMock.mockReset());

  it("get_calendar_data を 1 回呼び、「参加」の表記をすべて渡す", async () => {
    rpcMock.mockResolvedValue({
      data: { events: [], attendances: [], father_user_ids: [] },
      error: null,
    });
    await getCalendarData("t1");
    expect(rpcMock).toHaveBeenCalledTimes(1);
    expect(rpcMock).toHaveBeenCalledWith("get_calendar_data", {
      p_team_id: "t1",
      p_attending_statuses: ["present", "attend", "attending"],
    });
  });

  it("エラーはそのまま投げる", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { code: "42501" } });
    await expect(getCalendarData("t1")).rejects.toMatchObject({
      code: "42501",
    });
  });
});
