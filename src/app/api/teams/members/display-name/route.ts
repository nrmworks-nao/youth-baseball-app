import { NextResponse } from "next/server";
import {
  createAdminClient,
  jsonError,
  requireMemberManager,
} from "@/lib/supabase/api-auth";
import { DISPLAY_NAME_MAX_LENGTH } from "@/lib/utils/member-profile";

/**
 * メンバー管理者による同チームメンバーの表示名（users.display_name）更新API
 *
 * users テーブルの UPDATE ポリシーは本人のみ（users_update_own）。管理者向けに
 * RLS の UPDATE 枝を足すと line_user_id / email / phone など行全体の書き換えを
 * 許してしまうため、列を display_name に限定した service_role API で更新する。
 *
 * 認可: requireMemberManager（director / president / vice_president / is_admin。
 *       usePermission.canManageMembersPage と同じ集合）。
 *       対象ユーザーは指定チームの在籍メンバーであることを検証する。
 * 認証チェックは入力検証より前に行う（未認証に入力エラーの有無を返さない）。
 */
export async function PUT(req: Request) {
  try {
    const supabaseAdmin = createAdminClient();
    const body = await req.json().catch(() => ({}));
    const { teamId, userId, displayName } = body as {
      teamId?: unknown;
      userId?: unknown;
      displayName?: unknown;
    };

    if (typeof teamId !== "string" || !teamId) {
      return jsonError("チームIDが必要です", 400);
    }

    const auth = await requireMemberManager(supabaseAdmin, req, teamId);
    if (!auth.ok) return auth.response;

    if (typeof userId !== "string" || !userId) {
      return jsonError("ユーザーIDが必要です", 400);
    }
    if (typeof displayName !== "string") {
      return jsonError("名前の形式が正しくありません", 400);
    }
    const trimmed = displayName.trim();
    if (trimmed.length === 0) {
      return jsonError("名前を入力してください", 400);
    }
    if (trimmed.length > DISPLAY_NAME_MAX_LENGTH) {
      return jsonError(`名前は${DISPLAY_NAME_MAX_LENGTH}文字以内で入力してください`, 400);
    }

    // 対象は指定チームの在籍メンバーに限定する（他チームのユーザー名を書き換えられないようにする）
    const { data: membership } = await supabaseAdmin
      .from("team_members")
      .select("id")
      .eq("team_id", teamId)
      .eq("user_id", userId)
      .eq("is_active", true)
      .limit(1)
      .maybeSingle();
    if (!membership) {
      return jsonError("このチームのメンバーではありません", 404);
    }

    const { data: updatedRows, error: updateError } = await supabaseAdmin
      .from("users")
      .update({ display_name: trimmed })
      .eq("id", userId)
      .select("id");

    if (updateError) {
      console.error("メンバー表示名更新エラー:", updateError);
      return jsonError("処理に失敗しました", 500);
    }
    if (!updatedRows || updatedRows.length === 0) {
      return jsonError("更新対象が見つかりません", 404);
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("メンバー表示名更新APIエラー:", err);
    return jsonError("処理に失敗しました", 500);
  }
}
