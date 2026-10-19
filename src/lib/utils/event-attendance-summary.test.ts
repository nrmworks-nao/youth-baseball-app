import { describe, expect, it } from "vitest";
import {
  dedupePlayerRows,
  summarizeEventAttendance,
  type SummaryAttendanceRow,
} from "./event-attendance-summary";

const row = (
  player_id: string | null,
  user_id: string | null,
  status: string,
  flags: Partial<SummaryAttendanceRow> = {}
): SummaryAttendanceRow => ({
  event_id: "e1",
  player_id,
  user_id,
  status,
  can_help_setup: false,
  can_score: false,
  can_first_aid: false,
  can_pitch_count: false,
  can_plate_umpire: false,
  can_base_umpire: false,
  ...flags,
});

const MEMBERS = [
  { user_id: "director", permission_group: "director" },
  { user_id: "coach", permission_group: "coach" },
  { user_id: "mom", permission_group: "parent" },
  { user_id: "dad", permission_group: "parent" },
  { user_id: "treasurer", permission_group: "treasurer" },
];

describe("dedupePlayerRows", () => {
  it("同じ選手の行は responded_at が最も新しい行だけを残し、保護者の行はそのまま残す", () => {
    const old = { player_id: "p1", user_id: null, responded_at: "2026-10-01T00:00:00Z", status: "absent" };
    const latest = { player_id: "p1", user_id: null, responded_at: "2026-10-02T00:00:00Z", status: "present" };
    const parent = { player_id: null, user_id: "mom", responded_at: null, status: "present" };
    expect(dedupePlayerRows([old, parent, latest])).toEqual([parent, latest]);
  });
});

describe("summarizeEventAttendance", () => {
  it("選手・監督・コーチ・保護者に分けて数え、未回答は在籍中の人数から引く", () => {
    const summary = summarizeEventAttendance({
      eventId: "e1",
      rows: [
        row("p1", null, "present"),
        row("p2", null, "absent"),
        row("p3", null, "pending"),
        row("p4", null, "attending"),
        row(null, "coach", "present", { can_plate_umpire: true }),
        row(null, "director", "absent"),
        row(null, "mom", "present", { can_help_setup: true, can_score: true }),
        row(null, "treasurer", "late"),
      ],
      activePlayerCount: 6,
      activeMembers: MEMBERS,
      fatherUserIds: new Set(),
    });
    expect(summary.players).toEqual({ attending: 2, absent: 1, undecided: 1, noResponse: 2, total: 6 });
    expect(summary.coaches).toEqual({ attending: 1, absent: 1, undecided: 0, noResponse: 0, total: 2 });
    expect(summary.parents).toEqual({ attending: 1, absent: 0, undecided: 1, noResponse: 1, total: 3 });
    expect(summary.canHelpSetup).toBe(1);
    expect(summary.canScore).toBe(1);
    expect(summary.canPlateUmpire).toBe(1);
    expect(summary.responded).toBe(8);
    expect(summary.totalMembers).toBe(11);
    expect(summary.responseRate).toBe(73);
  });

  it("役割は「参加」の回答だけを数える", () => {
    const summary = summarizeEventAttendance({
      eventId: "e1",
      rows: [row(null, "mom", "absent", { can_help_setup: true, can_base_umpire: true })],
      activePlayerCount: 0,
      activeMembers: MEMBERS,
      fatherUserIds: new Set(),
    });
    expect(summary.canHelpSetup).toBe(0);
    expect(summary.canBaseUmpire).toBe(0);
  });

  it("父の人数は「参加」した選手以外の回答者のうち父の人数（監督・コーチも含む）", () => {
    const summary = summarizeEventAttendance({
      eventId: "e1",
      rows: [
        row(null, "coach", "present"),
        row(null, "dad", "present"),
        row(null, "mom", "present"),
        row(null, "director", "absent"),
        row("p1", "dad", "present"),
      ],
      activePlayerCount: 1,
      activeMembers: MEMBERS,
      fatherUserIds: new Set(["coach", "dad", "director"]),
    });
    expect(summary.fatherCount).toBe(2);
  });

  it("仮予定（includePlayers: false）は選手を数えず、父の人数と回答率は保護者・監督・コーチだけで出す", () => {
    const summary = summarizeEventAttendance({
      eventId: "e1",
      rows: [
        row("p1", null, "present"),
        row(null, "coach", "present"),
        row(null, "dad", "present"),
        row(null, "mom", "absent"),
      ],
      activePlayerCount: 6,
      activeMembers: MEMBERS,
      fatherUserIds: new Set(["dad"]),
      includePlayers: false,
    });
    expect(summary.players).toEqual({ attending: 0, absent: 0, undecided: 0, noResponse: 0, total: 0 });
    expect(summary.coaches).toEqual({ attending: 1, absent: 0, undecided: 0, noResponse: 1, total: 2 });
    expect(summary.parents).toEqual({ attending: 1, absent: 1, undecided: 0, noResponse: 1, total: 3 });
    expect(summary.fatherCount).toBe(1);
    expect(summary.responded).toBe(3);
    expect(summary.totalMembers).toBe(5);
    expect(summary.responseRate).toBe(60);
  });

  it("在籍中のメンバー・選手がいなければ回答率は null", () => {
    const summary = summarizeEventAttendance({
      eventId: "e1",
      rows: [],
      activePlayerCount: 0,
      activeMembers: [],
      fatherUserIds: new Set(),
    });
    expect(summary.responseRate).toBeNull();
    expect(summary.fatherCount).toBe(0);
  });
});
