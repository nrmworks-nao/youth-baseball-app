import { beforeEach, describe, expect, it, vi } from "vitest";

// supabase.from("event_attendances").insert(...).select().single() の呼び出しを記録するモック
const insertMock = vi.fn();
const singleMock = vi.fn();

vi.mock("@/lib/supabase/client", () => ({
  supabase: {
    from: vi.fn(() => ({
      insert: (row: unknown) => {
        insertMock(row);
        return { select: () => ({ single: singleMock }) };
      },
    })),
  },
}));

import { FamilyAttendanceAlreadyAnsweredError, insertFamilyAttendance } from "./events";

const INPUT = {
  event_id: "e1",
  team_id: "t1",
  user_id: "dad",
  responded_by: "mom",
  status: "present",
  note: "遅れて行きます",
  can_help_setup: true,
  can_score: false,
  can_first_aid: false,
  can_pitch_count: true,
};

describe("insertFamilyAttendance", () => {
  beforeEach(() => {
    insertMock.mockReset();
    singleMock.mockReset();
  });

  it("家族本人の保護者行（player_id なし）として responded_by 付きで INSERT する", async () => {
    singleMock.mockResolvedValue({ data: { id: "a1" }, error: null });
    await expect(insertFamilyAttendance(INPUT)).resolves.toEqual({ id: "a1" });
    expect(insertMock).toHaveBeenCalledTimes(1);
    const row = insertMock.mock.calls[0][0] as Record<string, unknown>;
    expect(row).toMatchObject({ ...INPUT, player_id: null });
    expect(typeof row.responded_at).toBe("string");
  });

  it("UNIQUE 違反（23505）は回答済みエラーにする", async () => {
    singleMock.mockResolvedValue({ data: null, error: { code: "23505", message: "duplicate key" } });
    const promise = insertFamilyAttendance(INPUT);
    await expect(promise).rejects.toBeInstanceOf(FamilyAttendanceAlreadyAnsweredError);
    await expect(promise).rejects.toMatchObject({ userId: "dad" });
  });

  it("それ以外のエラー（RLS 違反など）はそのまま throw する", async () => {
    const rlsError = { code: "42501", message: "new row violates row-level security policy" };
    singleMock.mockResolvedValue({ data: null, error: rlsError });
    await expect(insertFamilyAttendance(INPUT)).rejects.toBe(rlsError);
  });
});
