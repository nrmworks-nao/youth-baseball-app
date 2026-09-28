import { NextResponse } from "next/server";
import {
  createAdminClient,
  jsonError,
  resolveRequester,
} from "@/lib/supabase/api-auth";

/**
 * チーム退会API
 *
 * Authorization ヘッダのみを認可根拠とし、本人の退会のみ許可する。
 * body の userId は信用しない（なりすまし防止。以前の実装は body の userId を
 * そのまま対象にしており、無認証で任意の他人を退会させられる脆弱性があった）。
 * 後方互換のため body に userId を含めることは許容するが、セッションの本人と
 * 一致しない場合は拒否する。
 *
 * - team_members の is_active を false に変更
 * - チーム管理者が最後の1人の場合は退会不可
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { userId, teamId } = body as { userId?: string; teamId?: string };

    if (!teamId) {
      return jsonError("必須項目が不足しています", 400);
    }

    const supabaseAdmin = createAdminClient();
    const requesterId = await resolveRequester(supabaseAdmin, req);
    if (!requesterId) return jsonError("認証が必要です", 401);
    if (userId && userId !== requesterId) {
      return jsonError("自分以外のメンバーは退会させられません", 403);
    }

    // メンバー情報を取得（対象は常にセッション由来の本人）
    const { data: member, error: memberError } = await supabaseAdmin
      .from("team_members")
      .select("id, is_admin")
      .eq("team_id", teamId)
      .eq("user_id", requesterId)
      .eq("is_active", true)
      .single();

    if (memberError || !member) {
      return jsonError("メンバー情報が見つかりません", 404);
    }

    // チーム管理者の場合、他に管理者がいるかチェック
    if (member.is_admin) {
      const { count, error: countError } = await supabaseAdmin
        .from("team_members")
        .select("*", { count: "exact", head: true })
        .eq("team_id", teamId)
        .eq("is_admin", true)
        .eq("is_active", true);

      if (countError) {
        return jsonError("管理者チェックに失敗しました", 500);
      }

      if ((count ?? 0) <= 1) {
        return jsonError(
          "チーム管理者が他にいないため退会できません。先に別のメンバーをチーム管理者に設定してください。",
          400
        );
      }
    }

    // 退会処理（論理削除）。left_at を同時に設定し、承認待ち（left_at IS NULL）と
    // 退団済みを区別できるようにする
    const { error: updateError } = await supabaseAdmin
      .from("team_members")
      .update({ is_active: false, left_at: new Date().toISOString() })
      .eq("id", member.id);

    if (updateError) {
      console.error("退会処理エラー:", updateError);
      return jsonError("退会処理に失敗しました", 500);
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("チーム退会APIエラー:", err);
    return jsonError("チーム退会処理中にエラーが発生しました", 500);
  }
}
