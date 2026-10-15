import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcMock = vi.fn();
type AuthCallback = (event: string, session: { user: { id: string } } | null) => void;
const authCallbacks: AuthCallback[] = [];

vi.mock("@/lib/supabase/client", () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpcMock(...args),
    auth: { onAuthStateChange: (cb: AuthCallback) => authCallbacks.push(cb) },
  },
}));

// ログイン状態の監視はブラウザでだけ行うため、window がある状態にする
vi.stubGlobal("window", {});

function signIn(userId: string | null) {
  for (const cb of authCallbacks) cb("SIGNED_IN", userId ? { user: { id: userId } } : null);
}

import { getEventDetail, invalidateEventDetail, toEventDetail } from "./event-detail";

const attendanceRow = (overrides: Record<string, unknown>) => ({
  id: "a",
  event_id: "e1",
  team_id: "t1",
  player_id: null,
  user_id: null,
  status: "present",
  note: null,
  responded_by: null,
  responded_at: null,
  can_help_setup: false,
  can_score: false,
  can_first_aid: false,
  can_pitch_count: false,
  can_plate_umpire: false,
  can_base_umpire: false,
  players: null,
  users: null,
  ...overrides,
});

function response(eventType = "practice", withAttendance = true) {
  return {
    event: { id: "e1", team_id: "t1", event_type: eventType },
    attachments: [{ id: "x1" }],
    attendance: withAttendance
      ? {
          rows: [
            attendanceRow({ id: "a1", player_id: "p1", status: "absent", responded_at: "2026-10-01T00:00:00Z" }),
            attendanceRow({ id: "a2", player_id: "p1", status: "present", responded_at: "2026-10-02T00:00:00Z" }),
            attendanceRow({ id: "a3", user_id: "dad" }),
            attendanceRow({ id: "a4", user_id: "coach" }),
          ],
          active_players: [
            { id: "p1", name: "選手1", number: 1, grade: 6, card_photo_url: null },
            { id: "p2", name: "選手2", number: 2, grade: 5, card_photo_url: null },
          ],
          active_members: [
            { user_id: "coach", permission_group: "coach" },
            { user_id: "dad", permission_group: "parent" },
          ],
          relationships: [
            { user_id: "dad", relationship: null },
            { user_id: "dad", relationship: "父" },
            { user_id: "coach", relationship: "母" },
            { user_id: "coach", relationship: "父" },
          ],
        }
      : null,
  };
}

describe("toEventDetail", () => {
  it("同じ選手の行は最新の回答だけにし、集計・父の人数・続柄を作る", () => {
    const detail = toEventDetail(response() as never);
    expect(detail.attachments).toEqual([{ id: "x1" }]);
    expect(detail.attendance?.rows.map((r) => r.id)).toEqual(["a2", "a3", "a4"]);
    const summary = detail.attendance!.summary;
    expect(summary.players).toMatchObject({ attending: 1, noResponse: 1, total: 2 });
    expect(summary.coaches).toMatchObject({ attending: 1, total: 1 });
    expect(summary.parents).toMatchObject({ attending: 1, total: 1 });
    expect(summary.fatherCount).toBe(2);
    // 続柄は最初に見つかった値（未設定は飛ばす）
    expect(detail.attendance?.relationships).toEqual(new Map([["dad", "父"], ["coach", "母"]]));
  });

  it("出欠のない結果（練習なし）は attendance が null", () => {
    expect(toEventDetail(response("day_off", false) as never).attendance).toBeNull();
  });
});

describe("getEventDetail", () => {
  beforeEach(() => {
    rpcMock.mockReset();
    rpcMock.mockImplementation((_name: string, args: { p_include_day_off_attendance: boolean }) =>
      Promise.resolve({ data: response("practice", true), error: null, args })
    );
    invalidateEventDetail("e1");
  });

  it("予定詳細（reuse なし）は毎回取得し、参加者リスト・出欠回答（reuse）はその結果を使う", async () => {
    await getEventDetail("e1");
    await getEventDetail("e1");
    expect(rpcMock).toHaveBeenCalledTimes(2);
    expect(rpcMock).toHaveBeenLastCalledWith("get_event_detail", {
      p_event_id: "e1",
      p_include_day_off_attendance: false,
    });
    await getEventDetail("e1", { reuse: true, includeDayOffAttendance: true });
    expect(rpcMock).toHaveBeenCalledTimes(2);
  });

  it("出欠の登録後（invalidate）は取り直す", async () => {
    await getEventDetail("e1");
    invalidateEventDetail("e1");
    await getEventDetail("e1", { reuse: true, includeDayOffAttendance: true });
    expect(rpcMock).toHaveBeenCalledTimes(2);
  });

  it("ログアウト・別のユーザーでのログインのあとは前の結果を使わない", async () => {
    signIn("u1");
    await getEventDetail("e1");
    signIn("u1");
    await getEventDetail("e1", { reuse: true });
    expect(rpcMock).toHaveBeenCalledTimes(1);
    signIn("u2");
    await getEventDetail("e1", { reuse: true });
    expect(rpcMock).toHaveBeenCalledTimes(2);
    signIn(null);
    await getEventDetail("e1", { reuse: true });
    expect(rpcMock).toHaveBeenCalledTimes(3);
  });

  it("時間がたった結果は使わない", async () => {
    vi.useFakeTimers();
    try {
      await getEventDetail("e1");
      vi.advanceTimersByTime(61 * 1000);
      await getEventDetail("e1", { reuse: true });
      expect(rpcMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("練習なしで出欠を省いた結果は、出欠が要る画面では使わず出欠つきで取り直す", async () => {
    rpcMock.mockResolvedValueOnce({ data: response("day_off", false), error: null });
    await getEventDetail("e1");
    const detail = await getEventDetail("e1", { reuse: true, includeDayOffAttendance: true });
    expect(rpcMock).toHaveBeenCalledTimes(2);
    expect(rpcMock).toHaveBeenLastCalledWith("get_event_detail", {
      p_event_id: "e1",
      p_include_day_off_attendance: true,
    });
    expect(detail.attendance).not.toBeNull();
  });

  it("見えない・存在しない予定は PGRST116 のエラーにし、結果を残さない", async () => {
    rpcMock.mockResolvedValueOnce({ data: null, error: null });
    await expect(getEventDetail("e1")).rejects.toMatchObject({ code: "PGRST116" });
    await getEventDetail("e1", { reuse: true });
    expect(rpcMock).toHaveBeenCalledTimes(2);
  });
});
