import type { PermissionGroup } from "@/types";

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
 * 子供の個人情報を直接操作するため、監督(director)とチーム管理者（is_admin）に限定する。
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

/**
 * 会計管理（会費設定・請求の作成・編集・キャンセル・入金記録・収支台帳の記録）の権限を持つロール。
 * 仕様書 2.2 の「会費設定・請求の作成・編集・キャンセル」「入金記録・消込」「収支台帳の閲覧・記入」と同じ集合。
 * 収支台帳の登録済みの収支の修正・削除はこの集合ではなく canEditLedgerEntryRole（会計と個別付与のチーム管理者）。
 * チーム管理者（is_admin）は usePermission.hasPermission 側で常に許可される。
 * usePermission.canManageFees / canRecordPayments / canViewLedger の判定と、
 * PC サイドバー（src/app/(main)/layout.tsx）の「会計」の表示に使う。
 * RLS（20260923000006_accounting_manager_roles.sql の fee_settings / invoices / invoice_items /
 * payments / ledger_entries の管理用ポリシー）のロール条件と一致させること。
 */
export const ACCOUNTING_MANAGER_GROUPS: PermissionGroup[] = [
  "director",
  "president",
  "vice_president",
  "treasurer",
];

/**
 * 収支台帳の登録済みの収支の修正・削除権限（F-ACC-003）
 *
 * 会計（treasurer）と、個別付与のチーム管理者だけ。監督・会長・副会長は修正・削除できない
 * （閲覧と新規記入は ACCOUNTING_MANAGER_GROUPS のとおりできる）。
 * チーム管理者（is_admin）は役員（監督・会長・副会長）に自動で付くため、isAdmin だけでは判定しない。
 * 「個別付与のチーム管理者」は、役員以外で is_admin の人
 * （is_admin = 在籍中 かつ (役員 または is_admin_manual)。20260928000001）。
 * 個別付与のフラグが残っている人が役員になっている間も、修正・削除はできない。
 * usePermission.canEditLedgerEntries / RLS の ledger_entries_update・ledger_entries_delete・
 * ledger_entry_items_delete（20261219000002）と条件を一致させること。
 * RLS より広い集合を UI で許可すると、ボタンは見えるのに保存で「見つからない」エラーになる。
 */
export const canEditLedgerEntryRole = (
  permissionGroup: string | null,
  isAdmin: boolean
): boolean =>
  !!permissionGroup &&
  (permissionGroup === "treasurer" || (isAdmin && !isOfficerRole(permissionGroup)));

/**
 * 投稿（連絡）の作成権限
 *
 * 在籍中のチームメンバー全員（一般保護者 parent を含む）。
 * usePermission.canPostAnnouncements（canPost）/ RLS の posts_insert /
 * post-images の storage INSERT ポリシー（いずれも 20260912000003 で全ロールに拡大）と条件を一致させること。
 * RLS より広い集合を UI で許可すると、ボタンは見えるのに送信で RLS エラーになる。
 */
export const canPostRole = (
  permissionGroup: string | null,
  isAdmin: boolean
): boolean => !!permissionGroup || isAdmin;

/**
 * 投稿（連絡）の編集・削除権限
 *
 * 投稿者本人、または管理者（director / チーム管理者（is_admin））。
 * 投稿一覧・詳細・編集ページの表示/ガード判定と、
 * RLS の posts_update / posts_delete と条件を一致させること。
 */
export const canManagePostRole = (
  authorId: string,
  userId: string | null,
  permissionGroup: string | null,
  isAdmin: boolean
): boolean =>
  !!userId && (authorId === userId || isAdmin || permissionGroup === "director");

/**
 * 役員（チーム管理者が自動付与される役割）。
 * DB の public.is_officer_role()（20260928000001）と条件を一致させること。
 */
export const OFFICER_ROLES = ["director", "president", "vice_president"] as const;

export const isOfficerRole = (permissionGroup: string | null): boolean =>
  !!permissionGroup && (OFFICER_ROLES as readonly string[]).includes(permissionGroup);

/**
 * 選手の課題（player_tasks）の登録・コメント追加・クリア権限（編集・削除は加えて登録者本人であること）
 *
 * 選手のチームに在籍中（permissionGroup が null でない）で、監督(director)・コーチ(coach)、
 * またはサイト管理者（platform_admins。useSiteAdmin / DB の public.is_site_admin()）。
 * チーム管理者（team_members.is_admin）だけでは不可のため isAdmin は見ない。
 * サイト管理者でも、そのチームに在籍していなければ不可（permissionGroup が null）。
 * usePermission.canManagePlayerTasks / RLS の player_tasks_insert・player_tasks_update_clear・
 * player_tasks_update_edit・player_tasks_delete・player_task_comments_insert（20261004000002）と条件を一致させること。
 */
/**
 * 選手の課題（player_tasks / player_task_comments）の閲覧権限
 *
 * 選手のチームに在籍中（permissionGroup が null でない）のメンバー全員。役割は問わない。
 * RLS の player_tasks_select（20261121000002）と条件を一致させること。
 */
export const canViewPlayerTasksRole = (permissionGroup: string | null): boolean =>
  permissionGroup !== null;

export const canManagePlayerTasksRole = (
  permissionGroup: string | null,
  isSiteAdmin: boolean = false
): boolean =>
  permissionGroup !== null &&
  (permissionGroup === "director" || permissionGroup === "coach" || isSiteAdmin);
