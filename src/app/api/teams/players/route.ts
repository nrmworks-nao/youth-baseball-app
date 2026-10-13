import { type SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import {
  createAdminClient,
  findTeamByValidInviteCode,
  isActiveTeamMember,
  jsonError,
  requireTeamAdmin,
  resolveRequesterForRead,
} from "@/lib/supabase/api-auth";
import {
  BATTING_VALUES,
  GRADE_MAX,
  GRADE_MIN,
  PLAYER_NAME_MAX_LENGTH,
  PLAYER_NUMBER_MAX,
  PLAYER_NUMBER_MIN,
  normalizePosition,
  RELATIONSHIP_VALUES,
  parseOptionalSex,
  THROWING_VALUES,
} from "@/lib/utils/player-options";
import type { PlayerSex } from "@/types";

/**
 * チームの選手（子供）管理API
 *
 * GET:    既存選手一覧（保護者選択・招待参加フローで使用）
 * POST:   選手を新規登録（任意で保護者を紐づけ）— 管理者専用
 * PUT:    選手情報を更新 — 管理者専用
 * DELETE: 選手を退団扱いにする（is_active = false のソフト削除）— 管理者専用
 *
 * service_role を使う理由:
 *   1. user_children の INSERT は service_role API 経由に一本化する方針
 *      （20260810000007 の設計判断）に従うため
 *   2. RLS の director 枝には「紐づける保護者が同チームの在籍メンバーか」
 *      「選手が同チームか」の検証がなく、チーム跨ぎの紐づけを防げないため、
 *      本APIで明示的に検証する
 */

type PlayerInput = {
  name?: unknown;
  name_kana?: unknown;
  sex?: unknown;
  number?: unknown;
  grade?: unknown;
  position?: unknown;
  throwing_hand?: unknown;
  batting_hand?: unknown;
};

type PlayerColumns = {
  name: string;
  name_kana: string | null;
  sex: PlayerSex | null;
  number: number | null;
  grade: number | null;
  position: string | null;
  throwing_hand: string | null;
  batting_hand: string | null;
};

/** 空値を null、範囲外を不正として扱う整数パース */
function parseOptionalInt(
  value: unknown,
  min: number,
  max: number
): { ok: true; value: number | null } | { ok: false } {
  if (value == null || value === "") return { ok: true, value: null };
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    return { ok: false };
  }
  return { ok: true, value: parsed };
}

/** 空値を null、許可値以外を不正として扱う列挙パース */
function parseOptionalEnum(
  value: unknown,
  allowed: string[]
): { ok: true; value: string | null } | { ok: false } {
  if (value == null || value === "") return { ok: true, value: null };
  if (typeof value !== "string" || !allowed.includes(value)) return { ok: false };
  return { ok: true, value };
}

/**
 * 入力値を検証して DB 保存用に正規化する（エラー時はメッセージ文字列を返す）
 *
 * 部分更新方式: 入力に含まれるキーだけを結果に含める。
 * これがないと、投打の入力欄を持たない管理者の編集フォームからの PUT で
 * 保護者が設定した throwing_hand / batting_hand が null 上書きされてしまう。
 */
function normalizePlayerInput(
  input: PlayerInput,
  { requireName }: { requireName: boolean }
): Partial<PlayerColumns> | string {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return "選手情報の形式が不正です";
  }
  const result: Partial<PlayerColumns> = {};

  if (requireName || "name" in input) {
    const name = typeof input.name === "string" ? input.name.trim() : "";
    if (!name) return "選手名は必須です";
    if (name.length > PLAYER_NAME_MAX_LENGTH) {
      return `選手名は${PLAYER_NAME_MAX_LENGTH}文字以内で入力してください`;
    }
    result.name = name;
  }

  if ("name_kana" in input) {
    if (input.name_kana == null || input.name_kana === "") {
      result.name_kana = null;
    } else if (typeof input.name_kana !== "string") {
      return "フリガナの値が不正です";
    } else {
      const nameKana = input.name_kana.trim();
      if (nameKana.length > PLAYER_NAME_MAX_LENGTH) {
        return `フリガナは${PLAYER_NAME_MAX_LENGTH}文字以内で入力してください`;
      }
      result.name_kana = nameKana || null;
    }
  }

  if ("sex" in input) {
    const parsed = parseOptionalSex(input.sex);
    if (!parsed.ok) return "性別の値が不正です";
    result.sex = parsed.value;
  }

  if ("number" in input) {
    const parsed = parseOptionalInt(input.number, PLAYER_NUMBER_MIN, PLAYER_NUMBER_MAX);
    if (!parsed.ok) {
      return `背番号は${PLAYER_NUMBER_MIN}〜${PLAYER_NUMBER_MAX}の整数で入力してください`;
    }
    result.number = parsed.value;
  }

  if ("grade" in input) {
    const parsed = parseOptionalInt(input.grade, GRADE_MIN, GRADE_MAX);
    if (!parsed.ok) {
      return `学年は${GRADE_MIN}〜${GRADE_MAX}の範囲で入力してください`;
    }
    result.grade = parsed.value;
  }

  if ("position" in input) {
    if (input.position == null || input.position === "") {
      result.position = null;
    } else if (typeof input.position !== "string") {
      return "ポジションの値が不正です";
    } else {
      // 招待フロー等で登録された旧カタカナ表記も受理し、現行表記に正規化する
      const normalizedPosition = normalizePosition(input.position);
      if (!normalizedPosition) return "ポジションの値が不正です";
      result.position = normalizedPosition;
    }
  }

  if ("throwing_hand" in input) {
    const parsed = parseOptionalEnum(input.throwing_hand, THROWING_VALUES);
    if (!parsed.ok) return "投球方向の値が不正です";
    result.throwing_hand = parsed.value;
  }

  if ("batting_hand" in input) {
    const parsed = parseOptionalEnum(input.batting_hand, BATTING_VALUES);
    if (!parsed.ok) return "打席方向の値が不正です";
    result.batting_hand = parsed.value;
  }

  return result;
}

/** 選手一覧の閲覧資格。member はチーム内、invite は参加前の招待コード提示者 */
type PlayerListAccess = "member" | "invite" | null;

/**
 * GET の認可: 対象チームの在籍メンバー、または有効な招待コードの提示者。
 *
 * 招待コード枝が必要な理由: 招待参加フロー（/invite/[code]）は、まだチームに
 * 所属していない（多くの場合ログインもしていない）状態で既存選手を選択するため。
 * かつては認証なしで誰でも teamId を指定して子供の氏名を列挙できたため、
 * 招待コードの提示を必須にして塞ぐ。
 */
async function authorizePlayerListAccess(
  supabaseAdmin: SupabaseClient,
  req: Request,
  teamId: string,
  inviteCode: string | null
): Promise<PlayerListAccess> {
  const userId = await resolveRequesterForRead(supabaseAdmin, req);
  if (userId && (await isActiveTeamMember(supabaseAdmin, userId, teamId))) {
    return "member";
  }

  if (inviteCode) {
    // 期限切れの招待コードで子供の氏名を列挙されないよう、
    // コード一致だけでなく有効期限も検証する（共通ヘルパー）
    const invitedTeam = await findTeamByValidInviteCode(supabaseAdmin, inviteCode);
    if (invitedTeam && invitedTeam.id === teamId) return "invite";
  }

  return null;
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const teamId = searchParams.get("teamId");
    const inviteCode = searchParams.get("inviteCode");

    if (!teamId) return jsonError("チームIDが必要です", 400);

    const supabaseAdmin = createAdminClient();
    const access = await authorizePlayerListAccess(
      supabaseAdmin,
      req,
      teamId,
      inviteCode
    );
    if (!access) {
      return jsonError("選手一覧を取得する権限がありません", 403);
    }

    // 選手の選択に必要な最小限の項目のみ返す（生年月日・写真などは含めない）。
    // 保護者の実名は在籍メンバーにのみ返す。参加前（招待コードのみ）の相手には、
    // どの子に保護者が登録済みかを示す続柄だけを返し、全家庭の保護者名が
    // 招待リンク所持者に渡らないようにする。
    const guardianColumns =
      access === "member"
        ? "user_children(relationship, users:user_id(display_name))"
        : "user_children(relationship)";

    const { data: players, error } = await supabaseAdmin
      .from("players")
      .select(`id, name, number, grade, position, ${guardianColumns}`)
      .eq("team_id", teamId)
      .eq("is_active", true)
      .order("number", { ascending: true });

    if (error) {
      console.error("選手一覧取得エラー:", error);
      return jsonError("選手一覧の取得に失敗しました", 500);
    }

    return NextResponse.json({ players: players || [] });
  } catch (err) {
    console.error("選手一覧APIエラー:", err);
    return jsonError("処理に失敗しました", 500);
  }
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
      const guardianInTeam = await isActiveTeamMember(
        supabaseAdmin,
        guardianUserId,
        teamId
      );
      if (!guardianInTeam) {
        return jsonError("保護者はこのチームの在籍メンバーではありません", 400);
      }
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
        const { error: rollbackError } = await supabaseAdmin
          .from("players")
          .delete()
          .eq("id", newPlayer.id);
        if (rollbackError) {
          console.error("選手ロールバック失敗（孤児レコード残存）:", rollbackError);
        }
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
    // 「退団時の成績データは匿名化して保持」の方針に反するのを避ける
    // （個人情報の匿名化は未実装。docs/DECISIONS.md の設計判断を参照）。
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
