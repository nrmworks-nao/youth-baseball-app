import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { RELATIONSHIP_VALUES } from "@/lib/utils/player-options";

/**
 * 管理者による保護者-選手の紐づけ管理API
 *
 * POST:   選手に保護者を紐づける（user_children を追加）
 * DELETE: 選手と保護者の紐づけを解除する
 *
 * 権限: 対象チームに在籍（is_active = TRUE）する director または is_admin のみ。
 * 管理者が登録した選手は保護者未紐づけでも存在できるため、
 * 紐づけは後から本APIで追加・解除できる。
 */

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

function createAdminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );
}

type AuthResult =
  | { ok: true; userId: string }
  | { ok: false; response: NextResponse };

async function requireTeamAdmin(
  supabaseAdmin: SupabaseClient,
  req: Request,
  teamId: string
): Promise<AuthResult> {
  const token = req.headers.get("authorization")?.replace("Bearer ", "");
  if (!token) {
    return { ok: false, response: jsonError("認証が必要です", 401) };
  }

  const {
    data: { user: authUser },
    error: authError,
  } = await supabaseAdmin.auth.getUser(token);
  if (authError || !authUser) {
    return { ok: false, response: jsonError("認証に失敗しました", 401) };
  }

  const { data: membership } = await supabaseAdmin
    .from("team_members")
    .select("permission_group, is_admin")
    .eq("team_id", teamId)
    .eq("user_id", authUser.id)
    .eq("is_active", true)
    .limit(1)
    .maybeSingle();

  if (!membership) {
    return {
      ok: false,
      response: jsonError("このチームへのアクセス権限がありません", 403),
    };
  }
  if (membership.permission_group !== "director" && !membership.is_admin) {
    return {
      ok: false,
      response: jsonError("選手を管理する権限がありません", 403),
    };
  }

  return { ok: true, userId: authUser.id };
}

/** 選手が対象チームに属していることを確認する */
async function assertPlayerInTeam(
  supabaseAdmin: SupabaseClient,
  playerId: string,
  teamId: string
): Promise<NextResponse | null> {
  const { data: player } = await supabaseAdmin
    .from("players")
    .select("id")
    .eq("id", playerId)
    .eq("team_id", teamId)
    .limit(1)
    .maybeSingle();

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
    if (!playerId) return jsonError("選手IDが必要です", 400);
    if (!guardianUserId) return jsonError("保護者の指定が必要です", 400);
    if (relationship && !RELATIONSHIP_VALUES.includes(relationship)) {
      return jsonError("続柄の値が不正です", 400);
    }

    const supabaseAdmin = createAdminClient();
    const auth = await requireTeamAdmin(supabaseAdmin, req, teamId);
    if (!auth.ok) return auth.response;

    const playerError = await assertPlayerInTeam(supabaseAdmin, playerId, teamId);
    if (playerError) return playerError;

    // 保護者が同一チームの在籍メンバーであることを検証（チーム跨ぎの紐づけ防止）
    const { data: guardianMembership } = await supabaseAdmin
      .from("team_members")
      .select("id")
      .eq("team_id", teamId)
      .eq("user_id", guardianUserId)
      .eq("is_active", true)
      .limit(1)
      .maybeSingle();

    if (!guardianMembership) {
      return jsonError("保護者はこのチームの在籍メンバーではありません", 400);
    }

    const { error: linkError } = await supabaseAdmin
      .from("user_children")
      .upsert(
        {
          user_id: guardianUserId,
          player_id: playerId,
          team_id: teamId,
          relationship: relationship || null,
        },
        { onConflict: "user_id,player_id" }
      );

    if (linkError) {
      console.error("保護者紐づけエラー:", linkError);
      return jsonError("保護者の紐づけに失敗しました", 500);
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("保護者紐づけAPIエラー:", err);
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
    if (!playerId) return jsonError("選手IDが必要です", 400);
    if (!guardianUserId) return jsonError("保護者の指定が必要です", 400);

    const supabaseAdmin = createAdminClient();
    const auth = await requireTeamAdmin(supabaseAdmin, req, teamId);
    if (!auth.ok) return auth.response;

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
