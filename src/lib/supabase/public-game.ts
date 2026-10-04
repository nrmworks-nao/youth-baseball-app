/**
 * 公開試合（結果ページ・ライブ速報ページ）のデータ取得（サーバー側専用）
 *
 * /api/public/games/[gameId] と公開試合の結果ページ（Server Component）から呼ぶ。
 * 結果ページは以前は自分の API を HTTP で呼んでいたが、本番では呼び先の URL（NEXT_PUBLIC_SITE_URL /
 * VERCEL_URL）に届かず 404 になっていたため、同じ処理を直接呼ぶ。
 *
 * - 試合が公開（is_public）かつ進行中・終了、チームの公開ページが有効（public_page_enabled）な場合のみ返す
 * - 試合・出場登録・成績・プレー記録は anon キーで取得する（公開用の RLS が同じ条件で行を絞る）
 * - チーム設定と選手（id・名前・背番号）は service role で取得する。未ログインで players / teams を
 *   読めるポリシーは置かず、選手はこの試合の出場登録（game_lineups）にいる選手だけに限る
 * - 選手名を表示しない設定（show_player_names = false）なら選手名を null にして返す（名前を送らない）
 * - service role キーはサーバー側でのみ使い、戻り値に含めない
 */

import { createClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/api-auth";
import { toPublicPlayer, type PublicPlayerSource } from "@/lib/utils/public-player";
import type {
  PublicGamePayload,
  PublicGameRow,
  PublicLineupRow,
  PublicPlayer,
  PublicPlayRow,
  PublicStatRow,
} from "@/types";

/** 公開ページで見せる試合の状態（試合予定の段階では選手情報を出さない） */
const PUBLIC_GAME_STATUSES = ["in_progress", "completed"];

/** チームの公開設定（service role で取得。公開ページ有効の判定に使い、そのままは返さない） */
interface TeamSettingsRow {
  id: string;
  name: string;
  region: string | null;
  logo_url: string | null;
  public_page_enabled: boolean | null;
  show_player_names: boolean | null;
  show_player_stats: boolean | null;
}

/**
 * 公開試合のデータを取得する。公開の条件を満たさない（存在しない・非公開・試合予定・中止・
 * チームの公開ページが無効）場合は null
 */
export async function getPublicGameData(gameId: string): Promise<PublicGamePayload | null> {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );

  // アクセス制御は is_public=true のみ（share_token はセキュリティ制御として使用しない）
  const { data: game, error: gameError } = await supabase
    .from("games")
    .select("*")
    .eq("id", gameId)
    .eq("is_public", true)
    .in("status", PUBLIC_GAME_STATUSES)
    .maybeSingle<PublicGameRow>();
  if (gameError || !game) return null;

  // チームの公開設定（service role）
  const admin = createAdminClient();
  const { data: team, error: teamError } = await admin
    .from("teams")
    .select("id, name, region, logo_url, public_page_enabled, show_player_names, show_player_stats")
    .eq("id", game.team_id)
    .maybeSingle<TeamSettingsRow>();
  if (teamError || !team || team.public_page_enabled !== true) return null;
  const showPlayerNames = team.show_player_names === true;

  const [lineupRes, statsRes, playsRes] = await Promise.all([
    supabase
      .from("game_lineups")
      .select("*")
      .eq("game_id", gameId)
      .order("batting_order")
      .overrideTypes<Omit<PublicLineupRow, "players">[], { merge: false }>(),
    supabase
      .from("player_game_stats")
      .select("*")
      .eq("game_id", gameId)
      .overrideTypes<Omit<PublicStatRow, "players">[], { merge: false }>(),
    supabase
      .from("game_play_by_play")
      .select("*")
      .eq("game_id", gameId)
      .order("inning")
      .order("play_number")
      .overrideTypes<PublicPlayRow[], { merge: false }>(),
  ]);

  const lineups = lineupRes.data ?? [];
  const stats = statsRes.data ?? [];

  // この試合の出場登録にいる選手だけを取得する（列は id・名前・背番号のみ）
  const playerIds = Array.from(new Set(lineups.map((l) => l.player_id)));
  const playerById = new Map<string, PublicPlayer>();
  if (playerIds.length > 0) {
    const { data: players } = await admin
      .from("players")
      .select("id, name, number")
      .eq("team_id", game.team_id)
      .in("id", playerIds)
      .overrideTypes<PublicPlayerSource[], { merge: false }>();
    for (const p of players ?? []) {
      playerById.set(p.id, toPublicPlayer(p, showPlayerNames));
    }
  }

  return {
    game,
    team: {
      id: team.id,
      name: team.name,
      region: team.region ?? null,
      logo_url: team.logo_url ?? null,
      show_player_names: team.show_player_names === true,
      show_player_stats: team.show_player_stats === true,
    },
    lineups: lineups.map((l) => ({ ...l, players: playerById.get(l.player_id) ?? null })),
    stats: stats.map((s) => ({ ...s, players: playerById.get(s.player_id) ?? null })),
    plays: playsRes.data ?? [],
  };
}
