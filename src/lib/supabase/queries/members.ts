import { supabase } from "@/lib/supabase/client";
import { refreshCurrentTeam } from "@/lib/supabase/current-team";
import { callApi } from "@/lib/supabase/api-client";
import type { TeamMember } from "@/types";

/** 同一ユーザーが既にチームメンバーかチェック */
export async function isAlreadyMember(
  teamId: string,
  userId: string
): Promise<boolean> {
  const { data, error } = await supabase
    .from("team_members")
    .select("id")
    .eq("team_id", teamId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return !!data;
}

/**
 * 承認待ちメンバー取得
 *
 * 承認待ち = is_active = false かつ left_at IS NULL。
 * is_active = false は退会処理（deactivateMember / /api/teams/leave）を経た
 * 退団済みメンバーにも使われるため、left_at で区別しないと退団者が
 * 承認待ち一覧に混入し、「拒否」操作が退団児童のデータを誤って巻き込む。
 */
export async function getPendingMembers(teamId: string) {
  const { data, error } = await supabase
    .from("team_members")
    .select("*, users(id, display_name, avatar_url)")
    .eq("team_id", teamId)
    .eq("is_active", false)
    .is("left_at", null)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data as TeamMember[];
}

/**
 * メンバー承認
 *
 * team_members の有効化に加えて、申請時に新規作成された選手（players.is_active = false）
 * の有効化も必要になる。/api/teams/join は承認制チームで選手を is_active = false のまま
 * 作成するが、それを有効化する処理が他にないため、service_role API 側でまとめて行う
 * （クライアント直接 update では team_members しか更新できず、承認後も選手が
 * is_active = false のまま残ってしまう）。
 * 戻り値の playersActivationFailed は、選手の有効化処理自体がエラーになった場合に
 * true になる（activatedPlayers: 0 が「対象0名」なのか「失敗」なのかを区別するため）。
 */
export async function approveMember(
  teamId: string,
  memberId: string
): Promise<{ activatedPlayers: number; playersActivationFailed?: boolean }> {
  const data = await callApi(
    "/api/teams/members/approve",
    "POST",
    { teamId, memberId },
    "承認処理に失敗しました"
  );
  return data as { activatedPlayers: number; playersActivationFailed?: boolean };
}

/**
 * メンバー拒否（承認待ち申請の却下）
 *
 * 削除は申請者本人の紐づけと、申請時に新規作成された選手のみに限定される
 * （既存選手・記録のある選手は温存される。詳細は API 側コメントを参照）。
 * user_children / players を直接操作すると他の保護者の紐づけや既存選手を
 * 巻き込んで削除してしまうため、件数検証を行う service_role API を経由する。
 * 戻り値の keptPlayers は業務判断による温存件数（既存選手・他の保護者に紐づく・
 * 記録あり等）、failedPlayers は count/fetch/delete/rpc のエラーで判定・削除
 * できなかった件数（kept とは区別し、要フォローとして扱う）、orphanedPlayers は
 * 拒否の結果として保護者が0名になった選手件数（要フォロー）、removedPhotos は
 * 削除した顔写真件数。cleanupFailed は claim（申請の取り消し）は成功したが、
 * その後の紐づけ整理でエラーが起きたことを示す（申請は既に取り消し済みのため
 * 部分成功として扱い、他のフィールドは全て 0 になる）。
 */
export async function rejectMember(
  teamId: string,
  memberId: string
): Promise<{
  unlinked: number;
  deletedPlayers: number;
  keptPlayers: number;
  failedPlayers: number;
  orphanedPlayers: number;
  removedPhotos: number;
  cleanupFailed?: boolean;
}> {
  const data = await callApi(
    "/api/teams/members/reject",
    "POST",
    { teamId, memberId },
    "拒否処理に失敗しました"
  );
  return data as {
    unlinked: number;
    deletedPlayers: number;
    keptPlayers: number;
    failedPlayers: number;
    orphanedPlayers: number;
    removedPhotos: number;
    cleanupFailed?: boolean;
  };
}

/** アクティブメンバー一覧取得 */
export async function getTeamMembers(teamId: string) {
  const { data, error } = await supabase
    .from("team_members")
    .select("*, users(id, display_name, avatar_url)")
    .eq("team_id", teamId)
    .eq("is_active", true)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data as TeamMember[];
}

/**
 * メンバー役割更新
 *
 * RLS 拒否時に更新0件のまま「保存しました」と表示されないよう、
 * 更新行数を検証して fail-loud にする。
 */
export async function updateMemberRole(
  memberId: string,
  permissionGroup: string
): Promise<void> {
  const { data, error } = await supabase
    .from("team_members")
    .update({
      permission_group: permissionGroup,
    })
    .eq("id", memberId)
    .select("id");
  if (error) {
    // DB トリガが意図的に投げた業務エラー（P0001。例: チーム管理者が0人になる更新の拒否）は
    // 画面にそのまま出せる日本語のため、Error にして catch 側の err.message で表示させる
    if (error.code === "P0001") throw new Error(error.message);
    throw error;
  }
  if (!data || data.length === 0) {
    throw new Error("更新できませんでした（権限がありません）");
  }
  // 共有している所属チーム（ヘッダー・権限の判定など）を取り直す
  refreshCurrentTeam();
}

/**
 * メンバーのチーム管理者（個別付与）フラグ更新
 *
 * is_admin は DB トリガで自動計算されるため、個別付与フラグ is_admin_manual を更新する。
 * 役員（director / president / vice_president）は自動付与のため、この操作では解除できない。
 * RLS 拒否時に更新0件のまま成功扱いにならないよう、更新行数を検証して fail-loud にする。
 * チーム管理者が0人になる更新は DB トリガ（guard_last_admin_team_members）でも拒否される。
 */
export async function updateMemberAdminManual(
  memberId: string,
  isAdminManual: boolean
): Promise<void> {
  const { data, error } = await supabase
    .from("team_members")
    .update({ is_admin_manual: isAdminManual })
    .eq("id", memberId)
    .select("id");
  if (error) {
    // DB トリガが意図的に投げた業務エラー（P0001。例: チーム管理者が0人になる更新の拒否）は
    // 画面にそのまま出せる日本語のため、Error にして catch 側の err.message で表示させる
    if (error.code === "P0001") throw new Error(error.message);
    throw error;
  }
  if (!data || data.length === 0) {
    throw new Error("更新できませんでした（権限がありません）");
  }
  // 共有している所属チーム（ヘッダー・権限の判定など）を取り直す
  refreshCurrentTeam();
}

/**
 * メンバー退会（論理削除）
 *
 * is_active = false と同時に left_at を設定し、承認待ち（left_at IS NULL）と
 * 区別できるようにする。更新行数を検証し、0件（権限不足等）なら fail-loud にする。
 *
 * 対象がチーム管理者（is_admin = true）の場合、退会によりチームのチーム管理者が
 * 0人になるとアプリ内で復旧不能になる（is_admin の付与は既に非 is_admin の
 * 管理職からは行えない RLS 分割済みのため）。そのため退会処理の前に
 * 現在有効なチーム管理者数を確認し、対象が最後の1人であれば拒否する。
 */
export async function deactivateMember(
  teamId: string,
  memberId: string
): Promise<void> {
  const { data: target, error: fetchError } = await supabase
    .from("team_members")
    .select("id, is_admin")
    .eq("id", memberId)
    .eq("team_id", teamId)
    .single();
  if (fetchError) throw fetchError;

  if (target.is_admin) {
    const adminCount = await countAdmins(teamId);
    if (adminCount <= 1) {
      throw new Error(
        "チーム管理者は最低1名必要です。先に別のメンバーをチーム管理者に設定してください"
      );
    }
  }

  const { data, error } = await supabase
    .from("team_members")
    .update({ is_active: false, left_at: new Date().toISOString() })
    .eq("id", memberId)
    .eq("team_id", teamId)
    .select("id");
  if (error) {
    // DB トリガが意図的に投げた業務エラー（P0001。例: チーム管理者が0人になる更新の拒否）は
    // 画面にそのまま出せる日本語のため、Error にして catch 側の err.message で表示させる
    if (error.code === "P0001") throw new Error(error.message);
    throw error;
  }
  if (!data || data.length === 0) {
    throw new Error("退会処理ができませんでした（権限がありません）");
  }
  // 共有している所属チーム（ヘッダー・権限の判定など）を取り直す
  refreshCurrentTeam();
}

/** 在籍中のチーム管理者の数をカウント */
export async function countAdmins(teamId: string): Promise<number> {
  const { count, error } = await supabase
    .from("team_members")
    .select("*", { count: "exact", head: true })
    .eq("team_id", teamId)
    .eq("is_admin", true)
    .eq("is_active", true);
  if (error) throw error;
  return count ?? 0;
}

/** getActiveMembers の行（表示名・アイコンを結合済み。users の RLS で見えないユーザーは null） */
export type ActiveMemberRow = Pick<
  TeamMember,
  | "id"
  | "team_id"
  | "user_id"
  | "permission_group"
  | "is_admin"
  | "is_active"
  | "experience"
  | "motivation"
  | "created_at"
> & {
  users: { id: string; display_name: string; avatar_url: string | null } | null;
};

/**
 * アクティブメンバー全員の取得（保護者・スタッフ一覧用）
 *
 * 表示名・アイコンは users をリレーションで結合して同じ問い合わせで取る（以前は画面側で users を
 * 分割取得してマージしており、メンバー画面の問い合わせが2段階になっていた。ADR-0098）。
 * users の行は users の RLS で見える範囲だけ結合され、見えない行は users が null になる（分割取得と同じ結果）。
 * 保護者（parent）も含める点が getStaffMembers と異なる。
 */
export async function getActiveMembers(teamId: string): Promise<ActiveMemberRow[]> {
  const { data, error } = await supabase
    .from("team_members")
    .select(
      "id, team_id, user_id, permission_group, is_admin, is_active, experience, motivation, created_at, users(id, display_name, avatar_url)"
    )
    .eq("team_id", teamId)
    .eq("is_active", true)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []) as unknown as ActiveMemberRow[];
}

/** parent以外のアクティブメンバー取得（スタッフ用） */
export async function getStaffMembers(teamId: string) {
  const { data, error } = await supabase
    .from("team_members")
    .select("id, team_id, user_id, permission_group, is_admin, is_active, experience, motivation, created_at")
    .eq("team_id", teamId)
    .eq("is_active", true)
    .neq("permission_group", "parent")
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data as TeamMember[];
}

/**
 * メンバーの表示名（users.display_name）更新（メンバー管理者用）
 *
 * users の UPDATE ポリシーは本人のみのため、列を display_name に限定した
 * service_role API（/api/teams/members/display-name）を経由する。
 * 呼び出し側は director / president / vice_president / is_admin（canManageMembersPage）に限られる。
 */
export async function updateUserDisplayName(
  teamId: string,
  userId: string,
  displayName: string
): Promise<void> {
  await callApi(
    "/api/teams/members/display-name",
    "PUT",
    { teamId, userId, displayName },
    "名前の更新に失敗しました"
  );
}

/**
 * スタッフプロフィール（経験・意気込み）更新
 *
 * team_members への直接 update は RLS に自己更新枝がなく無音で0件更新になるため、
 * 本人確認・列制限を行う service_role API（/api/teams/members/profile）を経由する。
 */
export async function updateStaffProfile(
  memberId: string,
  updates: { experience?: string; motivation?: string }
): Promise<void> {
  await callApi(
    "/api/teams/members/profile",
    "PUT",
    { memberId, ...updates },
    "保存に失敗しました"
  );
}

/** メンバーの子供情報取得 */
export async function getMemberChildren(userId: string, teamId: string) {
  const { data, error } = await supabase
    .from("user_children")
    .select("*, players(*)")
    .eq("user_id", userId)
    .eq("team_id", teamId);
  if (error) throw error;
  return data;
}
