import { NextResponse } from "next/server";
import {
  createAdminClient,
  jsonError,
  resolveRequesterForRead,
} from "@/lib/supabase/api-auth";
import { TEAM_BASIC_INFO_MAX_IDS } from "@/lib/constants/team-search";
import type { TeamBasicInfo } from "@/types";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 1回で問い合わせられるチーム数の上限。超える場合は呼び出し側が分けて問い合わせる。
 * チーム検索はこの API を使わず /api/teams/search で絞り込んで取得する
 */
const MAX_TEAM_IDS = TEAM_BASIC_INFO_MAX_IDS;

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === "string");
}

/**
 * 他チームの基本情報（id・チーム名・地域・リーグ・ロゴ）を取得する（チーム間連携の表示用。
 * メッセージ・練習試合の相手チーム名、お気に入り、チームプロフィール）
 *
 * teams の SELECT ポリシーは所属チームのみのため、他チームの名前などはサーバー側（service role）で読む。
 * 以前は誰でも全チームを読めるポリシー（teams_select_by_invite_code）に頼っていたが、招待コードなど
 * 全列が読めてしまうため削除した。返すのは次のいずれかに当たるチームだけで、列も基本情報に限る。
 * - 自分が所属している（承認待ち・退団済みを含む。teams_select_member と同じ範囲）
 * - チームプロフィールを公開している（team_profiles.is_public = true。チーム検索に出るチーム）
 * - 自分の在籍チームとチーム間メッセージ・練習試合の申し込みをやり取りしている
 *
 * 認証: Authorization ヘッダのトークン（ログイン必須）
 */
export async function POST(req: Request) {
  try {
    const admin = createAdminClient();
    const userId = await resolveRequesterForRead(admin, req);
    if (!userId) return jsonError("認証が必要です", 401);

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return jsonError("リクエストの形式が正しくありません", 400);
    }
    const teamIds =
      typeof body === "object" && body !== null
        ? (body as Record<string, unknown>).teamIds
        : undefined;
    if (!isStringArray(teamIds) || teamIds.length > MAX_TEAM_IDS) {
      return jsonError("チームの指定が正しくありません", 400);
    }
    const requestedIds = Array.from(new Set(teamIds));
    if (requestedIds.some((id) => !UUID_REGEX.test(id))) {
      return jsonError("チームの指定が正しくありません", 400);
    }
    if (requestedIds.length === 0) {
      return NextResponse.json({ teams: [] });
    }

    // 本人の所属（在籍状態を問わず全行）
    const { data: memberships, error: membershipsError } = await admin
      .from("team_members")
      .select("team_id, is_active")
      .eq("user_id", userId);
    if (membershipsError) throw membershipsError;
    const memberTeamIds = new Set<string>((memberships ?? []).map((m) => m.team_id));
    const activeTeamIds: string[] = (memberships ?? [])
      .filter((m) => m.is_active === true)
      .map((m) => m.team_id);

    const allowed = new Set<string>(requestedIds.filter((id) => memberTeamIds.has(id)));
    const remaining = () => requestedIds.filter((id) => !allowed.has(id));

    // チームプロフィールを公開しているチーム
    if (remaining().length > 0) {
      const { data: profiles, error: profilesError } = await admin
        .from("team_profiles")
        .select("team_id")
        .eq("is_public", true)
        .in("team_id", remaining());
      if (profilesError) throw profilesError;
      for (const p of profiles ?? []) allowed.add(p.team_id);
    }

    // 在籍チームとメッセージ・練習試合の申し込みをやり取りしている相手チーム
    if (remaining().length > 0 && activeTeamIds.length > 0) {
      const others = remaining();
      // どちらの向き（自チーム → 相手 / 相手 → 自チーム）でもよい
      const results = await Promise.all(
        (["inter_team_messages", "match_requests"] as const).flatMap((table) => [
          admin
            .from(table)
            .select("from_team_id, to_team_id")
            .in("from_team_id", activeTeamIds)
            .in("to_team_id", others),
          admin
            .from(table)
            .select("from_team_id, to_team_id")
            .in("to_team_id", activeTeamIds)
            .in("from_team_id", others),
        ])
      );
      for (const { data, error } of results) {
        if (error) throw error;
        for (const row of data ?? []) {
          allowed.add(row.from_team_id);
          allowed.add(row.to_team_id);
        }
      }
    }

    const allowedIds = requestedIds.filter((id) => allowed.has(id));
    if (allowedIds.length === 0) {
      return NextResponse.json({ teams: [] });
    }

    const { data: teams, error: teamsError } = await admin
      .from("teams")
      .select("id, name, region, league, logo_url")
      .in("id", allowedIds);
    if (teamsError) throw teamsError;

    // null の列は省く（TeamBasicInfo の region / league / logo_url は省略可能）
    const result: TeamBasicInfo[] = (teams ?? []).map((t) => ({
      id: t.id,
      name: t.name,
      region: t.region ?? undefined,
      league: t.league ?? undefined,
      logo_url: t.logo_url ?? undefined,
    }));
    return NextResponse.json({ teams: result });
  } catch (err) {
    console.error("チーム基本情報の取得エラー:", err);
    return jsonError("チーム情報の取得に失敗しました", 500);
  }
}
