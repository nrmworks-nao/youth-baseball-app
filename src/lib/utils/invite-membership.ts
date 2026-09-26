import type { InviteMembershipStatus, TeamMember } from "@/types";

/**
 * 本人の team_members 行の所属状況の判定（招待ページ・ログイン後の振り分けで共通）
 *
 * team_members.is_active = false は「承認待ち」と「退団済み」の両方で使われるため、
 * left_at（退団日時）で区別する（承認待ち = is_active = false かつ left_at IS NULL）。
 * 退団済みは承認待ちとして扱わない（承認待ち画面を出すと、承認されない申請を待たせ続けてしまう）。
 *
 * DOM・Supabase クライアントに触れない純粋関数だけを置く（サーバーの API Route とクライアントの両方から使う）。
 */

/** 所属状況の判定に使う team_members の列 */
export type MembershipStateRow = Pick<TeamMember, "is_active" | "left_at">;

/** 在籍中のチームがあるときの遷移先 */
export const MEMBER_HOME_PATH = "/home";
/** 在籍中のチームがなく、承認待ちの参加申請があるときの遷移先（承認待ち画面） */
export const PENDING_APPROVAL_PATH = "/pending";
/** 在籍中のチームも承認待ちの参加申請もないときの遷移先（チーム作成） */
export const ONBOARDING_PATH = "/onboarding";

export type MembershipDestination =
  | typeof MEMBER_HOME_PATH
  | typeof PENDING_APPROVAL_PATH
  | typeof ONBOARDING_PATH;

/**
 * Supabase から取得した行（型の付かない値）が所属状況の判定に使える形かを確かめる型ガード
 * （is_active が boolean、left_at が文字列・null・未定義）
 */
export function isMembershipStateRow(value: unknown): value is MembershipStateRow {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.is_active === "boolean" &&
    (row.left_at === null ||
      row.left_at === undefined ||
      typeof row.left_at === "string")
  );
}

/** 承認待ち（is_active = false かつ left_at IS NULL）の行か */
export function isPendingMembership(row: MembershipStateRow): boolean {
  return !row.is_active && !row.left_at;
}

/**
 * 本人の所属状況からログイン後の遷移先を決める
 *
 * - 在籍中のチームが1つでもあれば /home
 * - 在籍中のチームがなく、承認待ちの行があれば承認待ち画面
 * - どちらもなければ（退団済みの行だけの人を含む）チーム作成
 *
 * @param memberships 本人の team_members 行（在籍状態を問わず全件）
 */
export function resolveMembershipDestination(
  memberships: readonly MembershipStateRow[]
): MembershipDestination {
  if (memberships.some((m) => m.is_active)) return MEMBER_HOME_PATH;
  if (memberships.some(isPendingMembership)) return PENDING_APPROVAL_PATH;
  return ONBOARDING_PATH;
}

/**
 * 招待リンクを開いたユーザーの、招待先チームに対する所属状況を判定する
 *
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
  if (own && isPendingMembership(own)) return { kind: "pending" };

  const otherTeam = memberships.find((m) => m.team_id !== teamId && m.is_active);
  if (otherTeam) return { kind: "other_team", teamId: otherTeam.team_id };

  return { kind: "none" };
}
