/**
 * 公開試合（結果ページ・ライブ速報ページ）のデータ取得（サーバー側専用）
 *
 * /api/public/games/[gameId] と公開試合の結果ページ・ライブ速報ページ（Server Component）から呼ぶ。
 * 結果ページは以前は自分の API を HTTP で呼んでいたが、本番では呼び先の URL（NEXT_PUBLIC_SITE_URL /
 * VERCEL_URL）に届かず 404 になっていたため、同じ処理を直接呼ぶ。
 *
 * - 試合が公開（is_public）かつ進行中・終了、チームの公開ページが有効（public_page_enabled）な場合のみ返す
 * - 取得はすべて service role で行い、公開の条件はここで確かめる。未ログインで games / teams / players /
 *   出場登録・成績・プレー記録を読めるポリシーには頼らない（あると、チームの設定がオフでも Supabase の API を
 *   直接呼べば読めてしまう）。選手はこの試合の出場登録（game_lineups）にいる選手だけに限る
 * - 選手名を表示しない設定（show_player_names = false）なら選手名を null にして返す（名前を送らない）
 * - 個人成績を表示しない設定（show_player_stats = false）なら個人成績にあたるデータを返さない
 *   （打撃・投手成績は空、打席ごとの結果は試合中の「現在の打者」「直近のプレー」に使う数件だけ）。
 *   チーム合計の安打数・失策数（summary）はサーバー側で数えて返す
 * - 各行は公開ページが使う列だけに絞る（試合のメモなど、他の列は返さない）
 * - service role キーはサーバー側でのみ使い、戻り値に含めない
 */

import { createAdminClient } from "@/lib/supabase/api-auth";
import { toPublicPlayer, type PublicPlayerSource } from "@/lib/utils/public-player";
import { calcPublicGameSummary, selectLivePlays } from "@/lib/utils/public-game-view";
import { buildPositionHistory } from "@/lib/scorebook/fielding-timeline";
import {
  buildBattingOrder,
  buildPitchingOrder,
  type StatOrderSubstitution,
} from "@/lib/utils/game-stat-order";
import type {
  PublicGamePayload,
  PublicGameRow,
  PublicLineupRow,
  PublicPlayer,
  PublicPlayRow,
  PublicStatOrder,
  PublicStatRow,
} from "@/types";
import type { InningHalf, Substitution } from "@/types/scorebook";

/** 公開ページで見せる試合の状態（試合予定の段階では選手情報を出さない） */
const PUBLIC_GAME_STATUSES = ["in_progress", "completed"];

/**
 * games から取得する列（PublicGameRow と一致させる。列を増減する場合は両方を更新する）
 * 試合のメモ・共有トークン・作成者など、公開ページで使わない列は取得しない
 */
const PUBLIC_GAME_COLUMNS =
  "id, team_id, opponent_name, game_date, result, score_team, score_opponent, game_type, status, is_home, inning_scores, total_innings, tiebreak_mode";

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

/** 出場登録の取得行（並び順の決定に先発・守備位置も使う。返すのは player_id・batting_order だけ） */
type LineupSource = Omit<PublicLineupRow, "players"> & {
  is_starter: boolean | null;
  position: string | null;
};
type StatSource = Omit<PublicStatRow, "players">;
/** プレー記録の取得行（登板順の決定に投手・記録時刻も使う。返すのは toPlayRow の列だけ） */
type PlaySource = PublicPlayRow & { pitcher_id?: string | null; created_at?: string | null };

/**
 * game_substitutions の取得行（本番の列名。対応は src/lib/supabase/queries/scorebook-live.ts の
 * rowToSubstitution と同じ）。成績表の並び順と守備位置の変遷の決定にだけ使い、記録そのものは公開ページに返さない
 */
interface SubstitutionSource {
  inning: number;
  half: InningHalf;
  sub_type: string;
  player_out_id: string;
  player_in_id: string;
  new_batting_order: number | null;
  new_position: string | null;
  created_at: string | null;
}

const EMPTY_STAT_ORDER: PublicStatOrder = { batting: [], pitching: [] };

/**
 * 成績表の並び順（打撃は打順、投手は登板順）を決める。返すのは stats にいる選手だけ
 * （出場登録・交代・相手打席の記録そのものは公開ページに返さない）
 */
function buildPublicStatOrder(
  lineups: readonly LineupSource[],
  substitutions: readonly SubstitutionSource[],
  plays: readonly PlaySource[],
  statPlayerIds: ReadonlySet<string>
): PublicStatOrder {
  const subs: StatOrderSubstitution[] = substitutions.map((s) => ({
    inning: s.inning,
    inning_half: s.half,
    substitution_type: s.sub_type,
    player_out_id: s.player_out_id,
    player_in_id: s.player_in_id,
    batting_order: s.new_batting_order,
    created_at: s.created_at,
  }));
  const orderLineups = lineups.map((l) => ({
    player_id: l.player_id,
    batting_order: l.batting_order,
    position: l.position,
    is_starter: l.is_starter === true,
  }));
  const orderPlays = plays.map((p) => ({
    inning: p.inning,
    play_number: p.play_number,
    pitcher_id: p.pitcher_id ?? null,
    is_opponent_play: p.is_opponent_play ?? null,
    created_at: p.created_at ?? null,
  }));
  const inStats = (playerId: string) => statPlayerIds.has(playerId);
  return {
    batting: buildBattingOrder(orderLineups, subs).filter(inStats),
    pitching: buildPitchingOrder(orderLineups, orderPlays).filter(inStats),
  };
}

function toGameRow(g: PublicGameRow): PublicGameRow {
  return {
    id: g.id,
    team_id: g.team_id,
    opponent_name: g.opponent_name,
    game_date: g.game_date,
    result: g.result ?? null,
    score_team: g.score_team ?? null,
    score_opponent: g.score_opponent ?? null,
    game_type: g.game_type,
    status: g.status ?? null,
    is_home: g.is_home ?? null,
    inning_scores: g.inning_scores,
    total_innings: g.total_innings ?? null,
    tiebreak_mode: g.tiebreak_mode ?? null,
  };
}

function toPlayRow(p: PublicPlayRow): PublicPlayRow {
  return {
    id: p.id,
    inning: p.inning,
    half: p.half,
    play_number: p.play_number,
    batter_id: p.batter_id,
    result: p.result,
    rbi: p.rbi ?? null,
    batting_order: p.batting_order,
    error_by: p.error_by ?? null,
    fielding_sequence: p.fielding_sequence ?? null,
    result_detail: p.result_detail ?? null,
    balls: p.balls ?? null,
    strikes: p.strikes ?? null,
    outs_after: p.outs_after ?? null,
    is_opponent_play: p.is_opponent_play ?? null,
    runners_before: p.runners_before ?? null,
    runners_after: p.runners_after ?? null,
  };
}

function toStatRow(s: StatSource, players: PublicPlayer | null): PublicStatRow {
  return {
    player_id: s.player_id,
    at_bats: s.at_bats ?? 0,
    hits: s.hits ?? 0,
    rbis: s.rbis ?? 0,
    walks: s.walks ?? 0,
    strikeouts: s.strikeouts ?? 0,
    innings_pitched: s.innings_pitched ?? 0,
    pitches_thrown: s.pitches_thrown ?? 0,
    hits_allowed: s.hits_allowed ?? 0,
    earned_runs: s.earned_runs ?? 0,
    walks_allowed: s.walks_allowed ?? 0,
    strikeouts_pitched: s.strikeouts_pitched ?? 0,
    is_winning_pitcher: s.is_winning_pitcher === true,
    is_losing_pitcher: s.is_losing_pitcher === true,
    players,
  };
}

/**
 * 公開試合のデータを取得する。公開の条件を満たさない（存在しない・非公開・試合予定・中止・
 * チームの公開ページが無効）場合は null
 */
export async function getPublicGameData(gameId: string): Promise<PublicGamePayload | null> {
  const admin = createAdminClient();

  // アクセス制御は is_public=true のみ（share_token はセキュリティ制御として使用しない）。
  // 未ログインで games を読めるポリシー（games_select_public）は 20261005000003 で削除したため、
  // 公開ページの試合はここ（service role）でだけ取得する
  const { data: game, error: gameError } = await admin
    .from("games")
    .select(PUBLIC_GAME_COLUMNS)
    .eq("id", gameId)
    .eq("is_public", true)
    .in("status", PUBLIC_GAME_STATUSES)
    .maybeSingle<PublicGameRow>();
  if (gameError || !game) return null;

  // チームの公開設定
  const { data: team, error: teamError } = await admin
    .from("teams")
    .select("id, name, region, logo_url, public_page_enabled, show_player_names, show_player_stats")
    .eq("id", game.team_id)
    .maybeSingle<TeamSettingsRow>();
  if (teamError || !team || team.public_page_enabled !== true) return null;
  const showPlayerNames = team.show_player_names === true;
  const showPlayerStats = team.show_player_stats === true;

  const [lineupRes, statsRes, playsRes, subsRes] = await Promise.all([
    admin
      .from("game_lineups")
      .select("*")
      .eq("game_id", gameId)
      .order("batting_order")
      .overrideTypes<LineupSource[], { merge: false }>(),
    admin
      .from("player_game_stats")
      .select("*")
      .eq("game_id", gameId)
      .overrideTypes<StatSource[], { merge: false }>(),
    admin
      .from("game_play_by_play")
      .select("*")
      .eq("game_id", gameId)
      .order("inning")
      .order("play_number")
      .overrideTypes<PlaySource[], { merge: false }>(),
    // 選手交代の記録は成績表の並び順と守備位置の変遷の決定にだけ使う（個人成績を表示する設定のときだけ取得し、返さない）
    showPlayerStats
      ? admin
          .from("game_substitutions")
          .select(
            "inning, half, sub_type, player_out_id, player_in_id, new_batting_order, new_position, created_at"
          )
          .eq("game_id", gameId)
          .order("created_at")
          .overrideTypes<SubstitutionSource[], { merge: false }>()
      : null,
  ]);

  const allStats = statsRes.data ?? [];
  // 相手打席（守備時の記録。batter_id は自チーム投手のプレースホルダ）は公開ページで使わないため返さない
  const ownPlays = (playsRes.data ?? []).filter((p) => !p.is_opponent_play).map(toPlayRow);
  // チーム合計は個人成績の設定にかかわらず、全データから数える
  const summary = calcPublicGameSummary(allStats, ownPlays);

  // 個人成績を表示しない設定では、打席ごとの結果は試合中のライブ速報に使う数件だけにする
  const plays = showPlayerStats
    ? ownPlays
    : game.status === "in_progress"
      ? selectLivePlays(ownPlays)
      : [];
  const stats = showPlayerStats ? allStats : [];

  // 成績表の並び順（個人成績を表示する設定のときだけ）。
  // 交代の記録が取得できなくても成績は返す（打順はスタメンの打順だけで決め、途中出場の選手は最後）
  const statOrder =
    showPlayerStats && stats.length > 0
      ? buildPublicStatOrder(
          lineupRes.data ?? [],
          subsRes?.data ?? [],
          playsRes.data ?? [],
          new Set(stats.map((s) => s.player_id))
        )
      : EMPTY_STAT_ORDER;

  // 守備位置の変遷（スコアシートの表示用。個人成績を表示する設定のときだけ）
  const positionHistory = showPlayerStats
    ? buildPositionHistory(
        lineupRes.data ?? [],
        (subsRes?.data ?? []).map((s) => ({
          inning: s.inning,
          inning_half: s.half,
          substitution_type: s.sub_type as Substitution["substitution_type"],
          player_out_id: s.player_out_id,
          player_in_id: s.player_in_id,
          batting_order: s.new_batting_order,
          position: s.new_position ?? undefined,
          created_at: s.created_at ?? undefined,
        }))
      )
    : null;

  // 出場登録は、個人成績を表示しない設定では返すプレーに出てくる選手だけにする
  const playBatterIds = new Set(plays.map((p) => p.batter_id));
  const lineups = (lineupRes.data ?? [])
    .filter((l) => showPlayerStats || playBatterIds.has(l.player_id))
    .map((l) => {
      const history = positionHistory?.get(l.player_id);
      return {
        player_id: l.player_id,
        batting_order: l.batting_order ?? null,
        ...(history ? { position_history: history } : {}),
      };
    });

  // 返す出場登録にいる選手だけを取得する（列は id・名前・背番号のみ）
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
    game: toGameRow(game),
    team: {
      id: team.id,
      name: team.name,
      region: team.region ?? null,
      logo_url: team.logo_url ?? null,
      show_player_names: showPlayerNames,
      show_player_stats: showPlayerStats,
    },
    lineups: lineups.map((l) => ({ ...l, players: playerById.get(l.player_id) ?? null })),
    stats: stats.map((s) => toStatRow(s, playerById.get(s.player_id) ?? null)),
    plays,
    summary,
    stat_order: statOrder,
  };
}
