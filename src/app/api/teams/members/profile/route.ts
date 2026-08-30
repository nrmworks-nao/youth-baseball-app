import { NextResponse } from "next/server";
import {
  createAdminClient,
  jsonError,
  resolveRequester,
} from "@/lib/supabase/api-auth";
import { PROFILE_FIELD_MAX_LENGTH } from "@/lib/utils/member-profile";

/**
 * スタッフ本人のプロフィール（経験・意気込み）更新API
 *
 * team_members に自己 UPDATE 枝を作ると permission_group / is_admin の
 * 自己変更を許してしまうため、列を限定した service_role API で本人更新を行う。
 * 対象は Authorization ヘッダから解決した本人（user_id 一致）の在籍メンバー行に限定する。
 * 認証チェックは入力検証より前に行い、未認証リクエストにボディ内容の妥当性を
 * 返さない（400 で入力エラーの有無を先に教えてしまう情報漏洩を防ぐ）。
 */
export async function PUT(req: Request) {
  try {
    const supabaseAdmin = createAdminClient();
    const requesterId = await resolveRequester(supabaseAdmin, req);
    if (!requesterId) return jsonError("認証が必要です", 401);

    const body = await req.json();
    const { memberId, experience, motivation } = body as {
      memberId?: string;
      experience?: unknown;
      motivation?: unknown;
    };

    if (!memberId) return jsonError("メンバーIDが必要です", 400);
    if (experience === undefined && motivation === undefined) {
      return jsonError("更新する項目がありません", 400);
    }

    const updates: { experience?: string; motivation?: string } = {};
    if (experience !== undefined) {
      if (typeof experience !== "string") {
        return jsonError("経験の形式が正しくありません", 400);
      }
      const trimmed = experience.trim();
      if (trimmed.length > PROFILE_FIELD_MAX_LENGTH) {
        return jsonError(`${PROFILE_FIELD_MAX_LENGTH}文字以内で入力してください`, 400);
      }
      updates.experience = trimmed;
    }
    if (motivation !== undefined) {
      if (typeof motivation !== "string") {
        return jsonError("意気込みの形式が正しくありません", 400);
      }
      const trimmed = motivation.trim();
      if (trimmed.length > PROFILE_FIELD_MAX_LENGTH) {
        return jsonError(`${PROFILE_FIELD_MAX_LENGTH}文字以内で入力してください`, 400);
      }
      updates.motivation = trimmed;
    }

    const { data: membership } = await supabaseAdmin
      .from("team_members")
      .select("id")
      .eq("id", memberId)
      .eq("user_id", requesterId)
      .eq("is_active", true)
      .maybeSingle();

    if (!membership) {
      return jsonError("自分のプロフィールのみ編集できます", 403);
    }

    const { data: updatedRows, error: updateError } = await supabaseAdmin
      .from("team_members")
      .update(updates)
      .eq("id", memberId)
      .eq("user_id", requesterId)
      .select("id");

    if (updateError) {
      console.error("スタッフプロフィール更新エラー:", updateError);
      return jsonError("処理に失敗しました", 500);
    }
    if (!updatedRows || updatedRows.length === 0) {
      return jsonError("更新対象が見つかりません", 404);
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("スタッフプロフィール更新APIエラー:", err);
    return jsonError("処理に失敗しました", 500);
  }
}
