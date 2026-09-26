import type { InviteMembershipStatus, TeamMember } from "@/types";

/**
 * 招待リンクを開いたユーザーの、招待先チームに対する所属状況を判定する
 *
 * team_members.is_active = false は「承認待ち」と「退団済み」の両方で使われるため、
 * left_at（退団日時）で区別する（承認待ち = is_active = false かつ left_at IS NULL）。
 * 退団済みは承認待ちとして扱わない（承認待ち画面を出すと、承認されない申請を待たせ続けてしまう）。
 * team_members は (team_id, user_id) が UNIQUE のため、招待先チームの行は高々1件。
 *
 * @param memberships 本人の team_members 行（在籍状態を問わず全件）
 * @param teamId 招待先チームの ID
 */
export function getInviteMembershipStatus(
  memberships: Pick<TeamMember, "team_id" | "is_active" | "left_at">[],
  teamId: string
): InviteMembershipStatus {
  const own = memberships.find((m) => m.team_id === teamId);
  if (own?.is_active) return { kind: "member" };
  if (own && !own.left_at) return { kind: "pending" };

  const otherTeam = memberships.find((m) => m.team_id !== teamId && m.is_active);
  if (otherTeam) return { kind: "other_team", teamId: otherTeam.team_id };

  return { kind: "none" };
}
