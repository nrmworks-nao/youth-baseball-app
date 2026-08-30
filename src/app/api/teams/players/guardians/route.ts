import { type SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import {
  createAdminClient,
  isActiveTeamMember,
  jsonError,
  requireTeamAdmin,
} from "@/lib/supabase/api-auth";
import { RELATIONSHIP_VALUES } from "@/lib/utils/player-options";

/**
 * 管理者による保護者-選手の紐づけ管理API
 *
 * POST:   選手に保護者を新規に紐づける（user_children を追加）。既存の紐づけが
 *         既にある場合は一意制約違反（23505）として 409 を返す（続柄の更新は
 *         PATCH 専用。POST を upsert にすると、他の管理者が直前に解除した紐づけを
 *         続柄変更の裏で復活させてしまうため）。在籍中（is_active = TRUE）の
 *         選手のみ対象で、退団済みの選手を指定した場合も 409 を返す。
 * PATCH:  既存の紐づけの続柄のみ更新（行が無ければ 404。POST と分離する理由:
 *         解除済み紐づけの復活＝アクセス権再付与を防ぐ）。退団済み選手の紐づけも対象。
 * DELETE: 選手と保護者の紐づけを解除する。退団済み選手の紐づけも対象。
 *
 * 権限: 対象チームに在籍（is_active = TRUE）する director または is_admin のみ。
 * 管理者が登録した選手は保護者未紐づけでも存在できるため、
 * 紐づけは後から本APIで追加・解除できる。
 */

/**
 * 選手が対象チームに存在するかを取得する（在籍・退団を問わない）
 *
 * 在籍要否のチェックはメッセージを分けたい呼び出し側（POST）で個別に行う。
 */
async function findPlayerInTeam(
  supabaseAdmin: SupabaseClient,
  playerId: string,
  teamId: string
): Promise<{ id: string; is_active: boolean } | null> {
  const { data: player } = await supabaseAdmin
    .from("players")
    .select("id, is_active")
    .eq("id", playerId)
    .eq("team_id", teamId)
    .limit(1)
    .maybeSingle();
  return player;
}

/**
 * 選手が対象チームに属していることを確認する（存在チェックのみ、在籍は問わない）
 *
 * PATCH/DELETE は退団後も残る既存の紐づけの続柄修正・解除ができるよう在籍を問わない。
 * POST（新規追加）は在籍要否で返すメッセージを変える必要があるため、この関数ではなく
 * findPlayerInTeam を個別に呼び出して is_active を判定する。
 */
async function assertPlayerInTeam(
  supabaseAdmin: SupabaseClient,
  playerId: string,
  teamId: string
): Promise<NextResponse | null> {
  const player = await findPlayerInTeam(supabaseAdmin, playerId, teamId);
  if (!player) return jsonError("選手が見つかりません", 404);
  return null;
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { teamId, playerId, guardianUserId, relationship } = body as {
      teamId?: string;
      playerId?: string;
      guardianUserId?: string;
      relationship?: string | null;
    };

    if (!teamId) return jsonError("チームIDが必要です", 400);

    // 認可を最初に行い、その後に入力値を検証する（players/route.ts と順序を統一）
    const supabaseAdmin = createAdminClient();
    const auth = await requireTeamAdmin(supabaseAdmin, req, teamId);
    if (!auth.ok) return auth.response;

    if (!playerId) return jsonError("選手IDが必要です", 400);
    if (!guardianUserId) return jsonError("保護者の指定が必要です", 400);
    if (relationship && !RELATIONSHIP_VALUES.includes(relationship)) {
      return jsonError("続柄の値が不正です", 400);
    }

    // 新規追加は在籍中の選手のみ許可する（退団済み選手への新規のアクセス権付与を防ぐ）。
    // 「選手が存在しない」（404）と「選手は存在するが退団済み」（409）でメッセージを
    // 分けるため、assertPlayerInTeam ではなく findPlayerInTeam を直接使う。
    const player = await findPlayerInTeam(supabaseAdmin, playerId, teamId);
    if (!player) return jsonError("選手が見つかりません", 404);
    if (!player.is_active) {
      return jsonError("退団した選手には保護者を紐づけられません", 409);
    }

    // 保護者が同一チームの在籍メンバーであることを検証（チーム跨ぎの紐づけ防止）
    const guardianInTeam = await isActiveTeamMember(
      supabaseAdmin,
      guardianUserId,
      teamId
    );
    if (!guardianInTeam) {
      return jsonError("保護者はこのチームの在籍メンバーではありません", 400);
    }

    // insert のみを行う（upsert にしない）。既存の紐づけがあれば一意制約違反として
    // 409 を返し、続柄の更新は PATCH に一本化する（POST 経由での意図しない
    // アクセス権復活を防ぐ設計。ファイル冒頭コメント参照）。
    const { error: linkError } = await supabaseAdmin.from("user_children").insert({
      user_id: guardianUserId,
      player_id: playerId,
      team_id: teamId,
      relationship: relationship || null,
    });

    if (linkError) {
      if (linkError.code === "23505") {
        return jsonError("この保護者は既に紐づけられています", 409);
      }
      console.error("保護者紐づけエラー:", linkError);
      return jsonError("保護者の紐づけに失敗しました", 500);
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("保護者紐づけAPIエラー:", err);
    return jsonError("処理に失敗しました", 500);
  }
}

export async function PATCH(req: Request) {
  try {
    const body = await req.json();
    const { teamId, playerId, guardianUserId, relationship } = body as {
      teamId?: string;
      playerId?: string;
      guardianUserId?: string;
      relationship?: string | null;
    };

    if (!teamId) return jsonError("チームIDが必要です", 400);

    const supabaseAdmin = createAdminClient();
    const auth = await requireTeamAdmin(supabaseAdmin, req, teamId);
    if (!auth.ok) return auth.response;

    if (!playerId) return jsonError("選手IDが必要です", 400);
    if (!guardianUserId) return jsonError("保護者の指定が必要です", 400);
    if (relationship && !RELATIONSHIP_VALUES.includes(relationship)) {
      return jsonError("続柄の値が不正です", 400);
    }

    // PATCH は退団済み選手の既存紐づけも更新対象にする
    const playerError = await assertPlayerInTeam(supabaseAdmin, playerId, teamId);
    if (playerError) return playerError;

    // 新規作成は絶対にしない（POST と分離）。行が存在する場合のみ続柄を更新する。
    // 他の管理者が直前に解除した紐づけを、続柄変更の裏で復活させない（＝子供データへの
    // アクセス権の意図しない再付与を防ぐ）ための設計。
    const { data: updated, error } = await supabaseAdmin
      .from("user_children")
      .update({ relationship: relationship || null })
      .eq("player_id", playerId)
      .eq("user_id", guardianUserId)
      .eq("team_id", teamId)
      .select("id");

    if (error) {
      console.error("続柄更新エラー:", error);
      return jsonError("続柄の更新に失敗しました", 500);
    }
    if (!updated || updated.length === 0) {
      return jsonError("紐づけが見つかりません", 404);
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("続柄更新APIエラー:", err);
    return jsonError("処理に失敗しました", 500);
  }
}

export async function DELETE(req: Request) {
  try {
    const body = await req.json();
    const { teamId, playerId, guardianUserId } = body as {
      teamId?: string;
      playerId?: string;
      guardianUserId?: string;
    };

    if (!teamId) return jsonError("チームIDが必要です", 400);

    const supabaseAdmin = createAdminClient();
    const auth = await requireTeamAdmin(supabaseAdmin, req, teamId);
    if (!auth.ok) return auth.response;

    if (!playerId) return jsonError("選手IDが必要です", 400);
    if (!guardianUserId) return jsonError("保護者の指定が必要です", 400);

    // DELETE は退団済み選手の既存紐づけも解除対象にする
    const playerError = await assertPlayerInTeam(supabaseAdmin, playerId, teamId);
    if (playerError) return playerError;

    // team_id 条件も付け、他チームの紐づけを削除できないようにする
    const { data: deleted, error } = await supabaseAdmin
      .from("user_children")
      .delete()
      .eq("player_id", playerId)
      .eq("user_id", guardianUserId)
      .eq("team_id", teamId)
      .select("id");

    if (error) {
      console.error("保護者紐づけ解除エラー:", error);
      return jsonError("保護者の紐づけ解除に失敗しました", 500);
    }
    if (!deleted || deleted.length === 0) {
      return jsonError("紐づけが見つかりません", 404);
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("保護者紐づけ解除APIエラー:", err);
    return jsonError("処理に失敗しました", 500);
  }
}
