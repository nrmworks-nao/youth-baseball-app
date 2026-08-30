export const ROLE_LABELS: Record<string, string> = {
  director: '監督',
  president: '会長',
  vice_president: '副会長',
  captain: '部長',
  coach: 'コーチ',
  treasurer: '会計',
  publicity: '広報',
  parent: '保護者',
};

export const getRoleLabel = (permissionGroup: string): string => {
  return ROLE_LABELS[permissionGroup] || permissionGroup;
};

export const ROLE_OPTIONS = Object.entries(ROLE_LABELS).map(([value, label]) => ({
  value,
  label,
}));

/**
 * 選手（子供）の登録・編集・退団権限
 *
 * 子供の個人情報を直接操作するため、監督(director)とサイト管理者に限定する。
 * usePermission.canManagePlayers / API の /api/teams/players の認可条件 /
 * RLS の director 枝と条件を一致させること。
 */
export const canManagePlayersRole = (
  permissionGroup: string | null,
  isAdmin: boolean
): boolean => isAdmin || permissionGroup === "director";

/**
 * メンバーの承認・拒否・退会・役割変更権限（仕様書: メンバー招待・ロール変更）。
 * usePermission.canManageMembersPage / API の requireMemberManager /
 * RLS の team_members_update_admin_vp・delete_admin_vp（20260830000002）と条件を一致させること。
 */
export const canManageMembersRole = (
  permissionGroup: string | null,
  isAdmin: boolean
): boolean =>
  isAdmin ||
  permissionGroup === "director" ||
  permissionGroup === "president" ||
  permissionGroup === "vice_president";
