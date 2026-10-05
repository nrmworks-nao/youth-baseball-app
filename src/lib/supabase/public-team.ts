/**
 * チーム公開ページのデータ取得（サーバー側専用）
 *
 * /api/public/teams/[teamId] とチーム公開ページ（Server Component）から呼ぶ。
 * ページは以前は自分の API を HTTP で呼んでいたが、本番では呼び先の URL（NEXT_PUBLIC_SITE_URL /
 * VERCEL_URL）に届かず 404 になっていたため、同じ処理を直接呼ぶ（公開試合の結果ページと同じ方式）。
 *
 * - チームの公開ページが有効（public_page_enabled）な場合のみ返す
 * - チーム・試合は service role で取得する。未ログインで teams / games を読めるポリシーは置かないため
 * - 返すのはチーム名・地域・ロゴと、一般公開（is_public）で終了した試合の一覧だけ。
 *   招待コード・公開設定などのチームの他の列、選手名・個人成績は含めない
 * - service role キーはサーバー側でのみ使い、戻り値に含めない
 */

import { createAdminClient } from "@/lib/supabase/api-auth";
import { orderGamesByDateTimeDesc } from "@/lib/supabase/game-order";
import type { PublicTeamGame, PublicTeamPagePayload } from "@/types";

/** 一覧に出す公開試合の上限 */
const PUBLIC_TEAM_GAMES_LIMIT = 20;

interface TeamRow {
  id: string;
  name: string;
  region: string | null;
  logo_url: string | null;
  public_page_enabled: boolean | null;
}

/**
 * チーム公開ページのデータを取得する。チームが存在しない・公開ページが無効なら null
 */
export async function getPublicTeamData(
  teamId: string
): Promise<PublicTeamPagePayload | null> {
  const admin = createAdminClient();

  const { data: team, error: teamError } = await admin
    .from("teams")
    .select("id, name, region, logo_url, public_page_enabled")
    .eq("id", teamId)
    .maybeSingle<TeamRow>();
  if (teamError) throw teamError;
  if (!team || team.public_page_enabled !== true) return null;

  // 公開試合一覧（一般公開で終了した試合のみ）
  // 並び順は試合一覧と同じ（試合日の降順 → 同日内は開始時間の降順（空は同日の末尾）→ 登録日時の降順）。
  // DB 側で並べてから上限を掛けるため、上限で切られる試合もこの順番どおりになる。
  // 開始時間は並び順にだけ使い、表示しないので取得列には含めない（order は取得しない列でも使える）
  const { data: games, error: gamesError } = await orderGamesByDateTimeDesc(
    admin
      .from("games")
      .select("id, game_date, opponent_name, result, score_team, score_opponent, game_type")
      .eq("team_id", teamId)
      .eq("is_public", true)
      .eq("status", "completed"),
    { tiebreak: { column: "created_at" } }
  )
    .limit(PUBLIC_TEAM_GAMES_LIMIT)
    .overrideTypes<PublicTeamGame[], { merge: false }>();
  if (gamesError) throw gamesError;

  return {
    team: {
      id: team.id,
      name: team.name,
      region: team.region ?? null,
      logo_url: team.logo_url ?? null,
    },
    games: (games ?? []).map((g) => ({
      id: g.id,
      game_date: g.game_date,
      opponent_name: g.opponent_name,
      result: g.result ?? null,
      score_team: g.score_team ?? null,
      score_opponent: g.score_opponent ?? null,
      game_type: g.game_type,
    })),
  };
}
