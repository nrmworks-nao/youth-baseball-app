import type { SupabaseClient } from "@supabase/supabase-js";
import {
  MEMBER_HOME_PATH,
  isMembershipStateRow,
  resolveMembershipDestination,
  type MembershipDestination,
} from "@/lib/utils/invite-membership";

/**
 * ログイン API（/api/auth/line・/api/auth/email）が返す、チーム所属に応じた遷移先を決める（サーバーサイド専用）
 *
 * 本人の team_members 行を在籍状態を問わず取得し、resolveMembershipDestination で判定する
 * （在籍中 → /home、承認待ちのみ → 承認待ち画面、どちらもなし → チーム作成）。
 *
 * 取得に失敗した場合は /home を返す。/home の (main) レイアウトのガードがクライアント側で
 * 所属状況を再取得して振り分け直すため、在籍メンバーを誤ってチーム作成へ送ることがない。
 *
 * @param supabaseAdmin service_role クライアント（RLS を経由せず本人の行を取得する）
 * @param userId 認証済みのユーザー ID（トークン検証済みの値を渡すこと）
 */
export async function getLoginDestination(
  supabaseAdmin: SupabaseClient,
  userId: string
): Promise<MembershipDestination> {
  const { data, error } = await supabaseAdmin
    .from("team_members")
    .select("is_active, left_at")
    .eq("user_id", userId);

  if (error) {
    console.error("ログイン後の遷移先判定 - team_members取得エラー:", error.message);
    return MEMBER_HOME_PATH;
  }

  return resolveMembershipDestination((data ?? []).filter(isMembershipStateRow));
}
