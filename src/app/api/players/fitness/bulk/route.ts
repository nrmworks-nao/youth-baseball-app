import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { fetchVerifiedUserId } from "@/lib/supabase/api-auth";
import {
  getFitnessField,
  isFitnessFieldKey,
  isValidFitnessValue,
} from "@/lib/utils/fitness-fields";

/**
 * 体力測定の一括保存 API
 *
 * POST /api/players/fitness/bulk
 * body: { teamId, measuredAt, field, entries: [{ playerId, value }] }
 *
 * - Bearer 認証 + 在籍チェック + 権限チェック（director / coach / is_admin。
 *   UI の canInputMeasurements と一致させる）
 * - service_role で (player_id, measured_at) の UPSERT を行い、
 *   指定種目カラムのみを上書きする（他種目の既存値は保持される）。
 *   一意制約は 20260901000007 で追加済み。
 */

function getServiceSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ENTRIES = 100;
/** 記録値の許容範囲（種目共通の粗い妥当性チェック。0 は「未測定」ではなく記録なので許容しない） */
const MAX_VALUE = 10000;

interface BulkEntry {
  playerId: string;
  value: number;
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      teamId?: string;
      measuredAt?: string;
      field?: string;
      entries?: { playerId?: string; value?: number }[];
    };
    const { teamId, measuredAt, field, entries } = body;

    // ---- 入力バリデーション ----
    if (!teamId || !measuredAt || !field || !entries?.length) {
      return NextResponse.json(
        { error: "teamId, measuredAt, field, entries は必須です" },
        { status: 400 }
      );
    }
    if (!UUID_REGEX.test(teamId)) {
      return NextResponse.json({ error: "不正なIDです" }, { status: 400 });
    }
    if (!DATE_REGEX.test(measuredAt) || Number.isNaN(Date.parse(measuredAt))) {
      return NextResponse.json(
        { error: "measuredAt は YYYY-MM-DD 形式で指定してください" },
        { status: 400 }
      );
    }
    if (!isFitnessFieldKey(field)) {
      return NextResponse.json({ error: "不正な種目です" }, { status: 400 });
    }
    if (entries.length > MAX_ENTRIES) {
      return NextResponse.json(
        { error: `一度に保存できるのは${MAX_ENTRIES}件までです` },
        { status: 400 }
      );
    }

    // 整数の種目（上体起こし・シャトルラン）は整数のみ受け付ける（FITNESS_FIELDS の integer）
    const fieldDef = getFitnessField(field);
    const validEntries: BulkEntry[] = [];
    for (const entry of entries) {
      if (
        !entry.playerId ||
        !UUID_REGEX.test(entry.playerId) ||
        typeof entry.value !== "number" ||
        !isValidFitnessValue(fieldDef, entry.value) ||
        entry.value >= MAX_VALUE
      ) {
        return NextResponse.json(
          {
            error: `記録値が不正です（0より大きい${fieldDef.integer ? "整数" : "数値"}を入力してください）`,
          },
          { status: 400 }
        );
      }
      validEntries.push({ playerId: entry.playerId, value: entry.value });
    }
    // 同一選手の重複エントリは UPSERT の同一バッチ内で衝突するため拒否する
    const uniquePlayerIds = new Set(validEntries.map((e) => e.playerId));
    if (uniquePlayerIds.size !== validEntries.length) {
      return NextResponse.json(
        { error: "同じ選手が複数回含まれています" },
        { status: 400 }
      );
    }

    // ---- 認証 ----
    const authHeader = request.headers.get("authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return NextResponse.json({ error: "認証が必要です" }, { status: 401 });
    }
    const token = authHeader.slice(7);

    const userId = await fetchVerifiedUserId(
      createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        { auth: { autoRefreshToken: false, persistSession: false } }
      ),
      token
    );
    if (!userId) {
      return NextResponse.json({ error: "認証に失敗しました" }, { status: 401 });
    }

    const supabase = getServiceSupabase();

    // ---- 権限チェック: director / coach / is_admin（canInputMeasurements と一致） ----
    const { data: membership } = await supabase
      .from("team_members")
      .select("permission_group, is_admin")
      .eq("team_id", teamId)
      .eq("user_id", userId)
      .eq("is_active", true)
      .single();

    const allowedGroups = ["director", "coach"];
    if (
      !membership ||
      (!allowedGroups.includes(membership.permission_group) &&
        !membership.is_admin)
    ) {
      return NextResponse.json(
        { error: "体力測定を入力する権限がありません" },
        { status: 403 }
      );
    }

    // ---- 対象選手が指定チームに所属しているか（テナント分離） ----
    const playerIds = validEntries.map((e) => e.playerId);
    const { data: teamPlayers, error: playersError } = await supabase
      .from("players")
      .select("id")
      .eq("team_id", teamId)
      .in("id", playerIds);
    if (playersError) {
      console.error("体力測定一括保存 - 選手確認エラー:", playersError.message);
      return NextResponse.json(
        { error: "選手情報の確認に失敗しました" },
        { status: 500 }
      );
    }
    if ((teamPlayers?.length ?? 0) !== playerIds.length) {
      return NextResponse.json(
        { error: "指定チームに所属していない選手が含まれています" },
        { status: 400 }
      );
    }

    // ---- UPSERT（指定種目カラムのみ上書き。他種目の値は保持される） ----
    const rows = validEntries.map((entry) => ({
      team_id: teamId,
      player_id: entry.playerId,
      measured_at: measuredAt,
      [field]: entry.value,
      recorded_by: userId,
    }));

    const { error: upsertError } = await supabase
      .from("player_fitness_records")
      .upsert(rows, { onConflict: "player_id,measured_at" });

    if (upsertError) {
      console.error("体力測定一括保存 - UPSERTエラー:", upsertError.message);
      return NextResponse.json(
        { error: "記録の保存に失敗しました" },
        { status: 500 }
      );
    }

    return NextResponse.json({ savedCount: validEntries.length });
  } catch (err) {
    console.error(
      "体力測定一括保存 - 予期しないエラー:",
      err instanceof Error ? err.message : err
    );
    return NextResponse.json(
      { error: "リクエストの処理に失敗しました" },
      { status: 500 }
    );
  }
}
