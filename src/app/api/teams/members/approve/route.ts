import { NextResponse } from "next/server";
import {
  createAdminClient,
  jsonError,
  requireMemberManager,
} from "@/lib/supabase/api-auth";

/**
 * 承認待ちメンバーの承認API
 *
 * service_role 経由にする理由:
 *   /api/teams/join は承認制チーム（require_approval）で申請時に新規作成する選手を
 *   players.is_active = false のまま作成するが、承認時にその選手を有効化する処理が
 *   他にないため、承認 API 側でまとめて行う必要がある
 *   （クライアント直接 update では team_members しか更新できない）。
 *
 * 有効化する選手の絞り込み:
 *   申請者の user_children から選手を洗い出し、team_id が一致し、かつ
 *   まだ is_active = false のまま かつ 申請日時（claim した team_members.created_at）
 *   以降に作成された選手のみを有効化する。既に在籍している選手（他の保護者経由で
 *   既に is_active = true）を誤って対象にしないため。
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { teamId, memberId } = body as { teamId?: string; memberId?: string };

    if (!teamId) return jsonError("チームIDが必要です", 400);
    if (!memberId) return jsonError("メンバーIDが必要です", 400);

    const supabaseAdmin = createAdminClient();
    const auth = await requireMemberManager(supabaseAdmin, req, teamId);
    if (!auth.ok) return auth.response;

    // 承認待ち（is_active = false かつ left_at IS NULL）の行のみを対象にする
    const { data: updatedRows, error: updateError } = await supabaseAdmin
      .from("team_members")
      .update({ is_active: true })
      .eq("id", memberId)
      .eq("team_id", teamId)
      .eq("is_active", false)
      .is("left_at", null)
      .select("id, user_id, created_at");

    if (updateError) {
      console.error("メンバー承認エラー:", updateError);
      return jsonError("処理に失敗しました", 500);
    }
    if (!updatedRows || updatedRows.length === 0) {
      return jsonError(
        "申請が見つかりません（承認済み・退団済みの可能性があります）",
        404
      );
    }
    const member = updatedRows[0];

    // 申請者が紐づけている選手を洗い出す
    const { data: childRows, error: childError } = await supabaseAdmin
      .from("user_children")
      .select("player_id")
      .eq("user_id", member.user_id)
      .eq("team_id", teamId);

    if (childError) {
      console.error("承認対象の子供紐づけ取得エラー:", childError);
      return jsonError("処理に失敗しました", 500);
    }
    const playerIds = [
      ...new Set((childRows ?? []).map((c: { player_id: string }) => c.player_id)),
    ];

    let activatedPlayers = 0;
    if (playerIds.length > 0) {
      const { data: activatedRows, error: activateError } = await supabaseAdmin
        .from("players")
        .update({ is_active: true })
        .in("id", playerIds)
        .eq("team_id", teamId)
        .eq("is_active", false)
        .gte("created_at", member.created_at)
        .select("id");

      if (activateError) {
        console.error("選手有効化エラー:", activateError);
        // team_members は既に承認済みのため 500 にはせず、選手側だけ未有効化として返す。
        // activatedPlayers: 0 は「対象0名」の正常系と区別が付かないため、
        // playersActivationFailed で失敗であることを明示する
        return NextResponse.json({
          success: true,
          activatedPlayers: 0,
          playersActivationFailed: true,
        });
      }
      activatedPlayers = activatedRows?.length ?? 0;
    }

    return NextResponse.json({ success: true, activatedPlayers });
  } catch (err) {
    console.error("メンバー承認APIエラー:", err);
    return jsonError("処理に失敗しました", 500);
  }
}
