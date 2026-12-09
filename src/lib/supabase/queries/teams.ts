import { supabase } from "@/lib/supabase/client";
import { refreshCurrentTeam } from "@/lib/supabase/current-team";
import { createInviteCode, getDefaultInviteExpiry } from "@/lib/utils/invite-code";
import type { InviteTeamInfo, Team, TeamMember, RankingConfig } from "@/types";

/** 自分の所属チーム一覧 */
export async function getMyTeams(userId: string) {
  const { data, error } = await supabase
    .from("team_members")
    .select("*, teams(*)")
    .eq("user_id", userId)
    .eq("is_active", true);
  if (error) throw error;
  return data;
}

/** 自分のチーム内権限を取得 */
export async function getMyTeamMember(teamId: string, userId: string) {
  const { data, error } = await supabase
    .from("team_members")
    .select("*")
    .eq("team_id", teamId)
    .eq("user_id", userId)
    .single();
  if (error) throw error;
  return data as TeamMember;
}

/**
 * 招待コードでチーム情報を取得する（有効期限チェックはサーバー側。無効・期限切れなら null）
 *
 * 未ログインでも開ける招待ページから呼ぶ。teams を誰でも読めるポリシーは置かないため、
 * サーバー API（/api/teams/invite/[code]、service role）が検索し、id・チーム名だけを返す。
 * 通信エラー・サーバーエラーは例外にする（呼び出し側で「無効」と同じ扱いにするかを決める）
 */
export async function fetchTeamByInviteCode(
  code: string
): Promise<InviteTeamInfo | null> {
  const res = await fetch(`/api/teams/invite/${encodeURIComponent(code)}`, {
    cache: "no-store",
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("チーム情報の取得に失敗しました");
  const json: unknown = await res.json();
  const team =
    typeof json === "object" && json !== null ? (json as { team?: unknown }).team : undefined;
  if (!isInviteTeamInfo(team)) throw new Error("チーム情報の取得に失敗しました");
  return { id: team.id, name: team.name };
}

function isInviteTeamInfo(value: unknown): value is InviteTeamInfo {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === "string" && typeof row.name === "string";
}

/**
 * 招待コードを再発行する（新しいコードと既定の有効期限を保存して返す）
 *
 * 再発行すると古いコードは使えなくなる。有効期限は発行から INVITE_EXPIRY_DAYS 日後
 */
export async function generateInviteCode(
  teamId: string
): Promise<{ code: string; expiresAt: string }> {
  const code = createInviteCode();
  const expiresAt = getDefaultInviteExpiry();

  const { error } = await supabase
    .from("teams")
    .update({
      invite_code: code,
      invite_expires_at: expiresAt,
    })
    .eq("id", teamId);
  if (error) throw error;
  return { code, expiresAt };
}

/** 参加承認設定の更新 */
export async function updateRequireApproval(
  teamId: string,
  value: boolean
): Promise<void> {
  const { error } = await supabase
    .from("teams")
    .update({ require_approval: value })
    .eq("id", teamId);
  if (error) throw error;
  // 共有している所属チーム（ヘッダー・権限の判定など）を取り直す
  refreshCurrentTeam();
}

/** チーム情報取得 */
export async function getTeam(teamId: string) {
  const { data, error } = await supabase
    .from("teams")
    .select("*")
    .eq("id", teamId)
    .single();
  if (error) throw error;
  return data as Team;
}

/** チーム情報更新（team_color は #rrggbb の 6 桁 HEX のみ。DB 側にも CHECK 制約あり） */
export async function updateTeam(
  teamId: string,
  data: {
    name?: string;
    region?: string;
    league?: string;
    team_color?: string;
  }
) {
  const { error } = await supabase.from("teams").update(data).eq("id", teamId);
  if (error) throw error;
  // 共有している所属チーム（ヘッダー・権限の判定など）を取り直す
  refreshCurrentTeam();
}

/** ランキング表示設定更新（F-RANK-002、RLS: director / vice_president / is_admin） */
export async function updateTeamRankingConfig(
  teamId: string,
  config: RankingConfig
) {
  const { error } = await supabase
    .from("teams")
    .update({ ranking_config: config })
    .eq("id", teamId);
  if (error) throw error;
  // 共有している所属チーム（ヘッダー・権限の判定など）を取り直す
  refreshCurrentTeam();
}
