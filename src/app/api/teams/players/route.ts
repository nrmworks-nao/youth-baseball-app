import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import {
  BATTING_VALUES,
  GRADE_MAX,
  GRADE_MIN,
  PLAYER_NAME_MAX_LENGTH,
  PLAYER_NUMBER_MAX,
  PLAYER_NUMBER_MIN,
  POSITION_VALUES,
  RELATIONSHIP_VALUES,
  THROWING_VALUES,
} from "@/lib/utils/player-options";

/**
 * 管理者による選手（子供）管理API
 *
 * POST:   選手を新規登録（任意で保護者を紐づけ）
 * PUT:    選手情報を更新
 * DELETE: 選手を退団扱いにする（is_active = false のソフト削除）
 *
 * 権限: 対象チームに在籍（is_active = TRUE）する director または is_admin のみ。
 *
 * service_role を使う理由:
 *   1. user_children の INSERT は service_role API 経由に一本化する方針
 *      （20260810000007 の設計判断）に従うため
 *   2. RLS の director 枝には「紐づける保護者が同チームの在籍メンバーか」
 *      「選手が同チームか」の検証がなく、チーム跨ぎの紐づけを防げないため、
 *      本APIで明示的に検証する
 */

/** 子供の個人情報を扱うため、レスポンスに保存内容を含めない（漏洩面の最小化） */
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

/**
 * リクエスタが対象チームの director / is_admin であることを検証する
 * （Authorization ヘッダのトークンのみを認可根拠とし、body の userId は信用しない）
 */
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

type PlayerInput = {
  name?: unknown;
  number?: unknown;
  grade?: unknown;
  position?: unknown;
  throwing_hand?: unknown;
  batting_hand?: unknown;
};

type NormalizedPlayer = {
  name?: string;
  number: number | null;
  grade: number | null;
  position: string | null;
  throwing_hand: string | null;
  batting_hand: string | null;
};

/** 入力値を検証して DB 保存用に正規化する（エラー時は文字列を返す） */
function normalizePlayerInput(
  input: PlayerInput,
  { requireName }: { requireName: boolean }
): NormalizedPlayer | string {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (requireName && !name) return "選手名は必須です";
  if (name && name.length > PLAYER_NAME_MAX_LENGTH) {
    return `選手名は${PLAYER_NAME_MAX_LENGTH}文字以内で入力してください`;
  }

  let number: number | null = null;
  if (input.number != null && input.number !== "") {
    const parsed = Number(input.number);
    if (!Number.isInteger(parsed) || parsed < PLAYER_NUMBER_MIN || parsed > PLAYER_NUMBER_MAX) {
      return `背番号は${PLAYER_NUMBER_MIN}〜${PLAYER_NUMBER_MAX}の整数で入力してください`;
    }
    number = parsed;
  }

  let grade: number | null = null;
  if (input.grade != null && input.grade !== "") {
    const parsed = Number(input.grade);
    if (!Number.isInteger(parsed) || parsed < GRADE_MIN || parsed > GRADE_MAX) {
      return `学年は${GRADE_MIN}〜${GRADE_MAX}の範囲で入力してください`;
    }
    grade = parsed;
  }

  const pickEnum = (value: unknown, allowed: string[]): string | null | undefined => {
    if (value == null || value === "") return null;
    if (typeof value !== "string" || !allowed.includes(value)) return undefined;
    return value;
  };

  const position = pickEnum(input.position, POSITION_VALUES);
  if (position === undefined) return "ポジションの値が不正です";
  const throwingHand = pickEnum(input.throwing_hand, THROWING_VALUES);
  if (throwingHand === undefined) return "投球方向の値が不正です";
  const battingHand = pickEnum(input.batting_hand, BATTING_VALUES);
  if (battingHand === undefined) return "打席方向の値が不正です";

  return {
    ...(name ? { name } : {}),
    number,
    grade,
    position,
    throwing_hand: throwingHand,
    batting_hand: battingHand,
  };
}

/** 紐づけ先の保護者が同一チームの在籍メンバーであることを検証する */
async function assertGuardianInTeam(
  supabaseAdmin: SupabaseClient,
  guardianUserId: string,
  teamId: string
): Promise<NextResponse | null> {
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
  return null;
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { teamId, player, guardianUserId, relationship } = body as {
      teamId?: string;
      player?: PlayerInput;
      guardianUserId?: string | null;
      relationship?: string | null;
    };

    if (!teamId) return jsonError("チームIDが必要です", 400);

    const supabaseAdmin = createAdminClient();
    const auth = await requireTeamAdmin(supabaseAdmin, req, teamId);
    if (!auth.ok) return auth.response;

    const normalized = normalizePlayerInput(player ?? {}, { requireName: true });
    if (typeof normalized === "string") return jsonError(normalized, 400);

    if (relationship && !RELATIONSHIP_VALUES.includes(relationship)) {
      return jsonError("続柄の値が不正です", 400);
    }
    if (guardianUserId) {
      const guardianError = await assertGuardianInTeam(
        supabaseAdmin,
        guardianUserId,
        teamId
      );
      if (guardianError) return guardianError;
    }

    const { data: newPlayer, error: playerError } = await supabaseAdmin
      .from("players")
      .insert({ team_id: teamId, ...normalized, is_active: true })
      .select("id")
      .single();

    if (playerError || !newPlayer) {
      console.error("選手登録エラー:", playerError);
      return jsonError("選手の登録に失敗しました", 500);
    }

    if (guardianUserId) {
      const { error: linkError } = await supabaseAdmin
        .from("user_children")
        .upsert(
          {
            user_id: guardianUserId,
            player_id: newPlayer.id,
            team_id: teamId,
            relationship: relationship || null,
          },
          { onConflict: "user_id,player_id" }
        );

      if (linkError) {
        console.error("保護者紐づけエラー:", linkError);
        // 紐づけに失敗した選手を残すと重複登録の温床になるためロールバックする
        await supabaseAdmin.from("players").delete().eq("id", newPlayer.id);
        return jsonError("保護者の紐づけに失敗しました", 500);
      }
    }

    return NextResponse.json({ success: true, playerId: newPlayer.id });
  } catch (err) {
    console.error("選手登録APIエラー:", err);
    return jsonError("処理に失敗しました", 500);
  }
}

export async function PUT(req: Request) {
  try {
    const body = await req.json();
    const { teamId, playerId, data } = body as {
      teamId?: string;
      playerId?: string;
      data?: PlayerInput;
    };

    if (!teamId) return jsonError("チームIDが必要です", 400);
    if (!playerId) return jsonError("選手IDが必要です", 400);

    const supabaseAdmin = createAdminClient();
    const auth = await requireTeamAdmin(supabaseAdmin, req, teamId);
    if (!auth.ok) return auth.response;

    const normalized = normalizePlayerInput(data ?? {}, { requireName: true });
    if (typeof normalized === "string") return jsonError(normalized, 400);

    // team_id 条件を付けて、他チームの選手を更新できないようにする
    const { data: updated, error } = await supabaseAdmin
      .from("players")
      .update(normalized)
      .eq("id", playerId)
      .eq("team_id", teamId)
      .select("id");

    if (error) {
      console.error("選手更新エラー:", error);
      return jsonError("選手情報の更新に失敗しました", 500);
    }
    if (!updated || updated.length === 0) {
      return jsonError("選手が見つかりません", 404);
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("選手更新APIエラー:", err);
    return jsonError("処理に失敗しました", 500);
  }
}

export async function DELETE(req: Request) {
  try {
    const body = await req.json();
    const { teamId, playerId } = body as { teamId?: string; playerId?: string };

    if (!teamId) return jsonError("チームIDが必要です", 400);
    if (!playerId) return jsonError("選手IDが必要です", 400);

    const supabaseAdmin = createAdminClient();
    const auth = await requireTeamAdmin(supabaseAdmin, req, teamId);
    if (!auth.ok) return auth.response;

    // 物理削除ではなく is_active = false のソフト削除にする。
    // 成績・出欠などの関連データは ON DELETE CASCADE で消えるため、
    // 「退団時の成績データは匿名化して保持」の方針に反するのを避ける。
    const { data: updated, error } = await supabaseAdmin
      .from("players")
      .update({ is_active: false })
      .eq("id", playerId)
      .eq("team_id", teamId)
      .select("id");

    if (error) {
      console.error("選手退団エラー:", error);
      return jsonError("選手の退団処理に失敗しました", 500);
    }
    if (!updated || updated.length === 0) {
      return jsonError("選手が見つかりません", 404);
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("選手退団APIエラー:", err);
    return jsonError("処理に失敗しました", 500);
  }
}
