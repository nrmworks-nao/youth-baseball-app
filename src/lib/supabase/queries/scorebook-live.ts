import { supabase } from "@/lib/supabase/client";
import type {
  PlayByPlay,
  PlayResult,
  InningHalf,
  RunnerState,
  Substitution,
} from "@/types/scorebook";
import type { InningScore, PlayerGameStats, GameResult } from "@/types";

// game_play_by_play テーブルの実カラム名（DB スキーマ）。
// TypeScript 型 PlayByPlay のフィールド名とは異なる（result vs play_result 等）ため
// getPlayByPlays() 内で正規化する。
interface PlayByPlayRow {
  id: string;
  game_id: string;
  team_id: string;
  inning: number;
  half: InningHalf;
  play_number: number;
  batter_id: string;
  pitcher_id: string;
  result: PlayResult;
  result_detail: string | null;
  bases_reached: number | null;
  rbi: number | null;
  scored: boolean | null;
  balls: number | null;
  strikes: number | null;
  pitch_count: number | null;
  fielding_sequence: string | null;
  error_by: string | null;
  outs_after: number | null;
  runners_before: RunnerState | null;
  runners_after: RunnerState | null;
  score_team_after: number | null;
  score_opponent_after: number | null;
  created_at: string;
  batter?: { id: string; name: string; number: number } | null;
  pitcher?: { id: string; name: string; number: number } | null;
}

const EMPTY_RUNNERS: RunnerState = { first: null, second: null, third: null };

function rowToPlayByPlay(row: PlayByPlayRow): PlayByPlay {
  return {
    id: row.id,
    game_id: row.game_id,
    team_id: row.team_id,
    inning: row.inning,
    inning_half: row.half,
    play_number: row.play_number,
    batter_id: row.batter_id,
    pitcher_id: row.pitcher_id,
    play_result: row.result,
    balls_before: row.balls ?? 0,
    strikes_before: row.strikes ?? 0,
    outs_before: 0,
    runners_before: row.runners_before ?? EMPTY_RUNNERS,
    runners_after: row.runners_after ?? EMPTY_RUNNERS,
    outs_after: row.outs_after ?? 0,
    score_team_after: row.score_team_after ?? 0,
    score_opponent_after: row.score_opponent_after ?? 0,
    rbis: row.rbi ?? 0,
    pitch_count: row.pitch_count ?? 0,
    fielding_sequence: row.fielding_sequence ?? row.result_detail ?? undefined,
    error_by: row.error_by ?? undefined,
    created_at: row.created_at,
    batter: row.batter ?? undefined,
    pitcher: row.pitcher ?? undefined,
  };
}

/** プレーバイプレーを INSERT */
export async function savePlayByPlay(play: Omit<PlayByPlay, "id" | "created_at">) {
  const { data, error } = await supabase
    .from("game_play_by_play")
    .insert({
      game_id: play.game_id,
      team_id: play.team_id,
      inning: play.inning,
      inning_half: play.inning_half,
      play_number: play.play_number,
      batter_id: play.batter_id,
      pitcher_id: play.pitcher_id,
      play_result: play.play_result,
      balls_before: play.balls_before,
      strikes_before: play.strikes_before,
      outs_before: play.outs_before,
      runners_before: play.runners_before,
      runners_after: play.runners_after,
      outs_after: play.outs_after,
      score_team_after: play.score_team_after,
      score_opponent_after: play.score_opponent_after,
      rbis: play.rbis,
      pitch_count: play.pitch_count,
      fielding_sequence: play.fielding_sequence,
      error_by: play.error_by,
      notes: play.notes,
    })
    .select()
    .single();
  if (error) throw error;
  return data as PlayByPlay;
}

/** 試合のプレーバイプレーを全取得 */
export async function getPlayByPlays(gameId: string): Promise<PlayByPlay[]> {
  const { data, error } = await supabase
    .from("game_play_by_play")
    .select(`
      *,
      batter:players!batter_id(id, name, number),
      pitcher:players!pitcher_id(id, name, number)
    `)
    .eq("game_id", gameId)
    .order("inning", { ascending: true })
    .order("play_number", { ascending: true });
  if (error) throw error;
  return (data as PlayByPlayRow[]).map(rowToPlayByPlay);
}

/** Undo用に最後のプレーを削除 */
export async function deletePlayByPlay(playId: string) {
  const { error } = await supabase
    .from("game_play_by_play")
    .delete()
    .eq("id", playId);
  if (error) throw error;
}

/** 選手交代を INSERT */
export async function saveSubstitution(sub: Omit<Substitution, "id" | "created_at">) {
  const { data, error } = await supabase
    .from("game_substitutions")
    .insert(sub)
    .select()
    .single();
  if (error) throw error;
  return data as Substitution;
}

/** 選手交代記録を全取得 */
export async function getSubstitutions(gameId: string) {
  const { data, error } = await supabase
    .from("game_substitutions")
    .select("*")
    .eq("game_id", gameId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data as Substitution[];
}

/** 試合ステータスの更新 */
export async function updateGameStatus(
  gameId: string,
  status: "scheduled" | "in_progress" | "completed" | "cancelled"
) {
  const { error } = await supabase
    .from("games")
    .update({ status })
    .eq("id", gameId);
  if (error) throw error;
}

/** 公開設定の更新 */
export async function updateGamePublicSettings(
  gameId: string,
  settings: { is_public: boolean; share_token?: string }
) {
  const { error } = await supabase
    .from("games")
    .update(settings)
    .eq("id", gameId);
  if (error) throw error;
}

/** 試合終了時の一括保存 */
export async function finalizeGameStats(
  gameId: string,
  stats: Array<Omit<PlayerGameStats, "id" | "created_at" | "updated_at" | "player" | "players">>,
  inningScores: InningScore[],
  result: GameResult,
  scoreTeam: number,
  scoreOpponent: number
) {
  // player_game_stats の一括 upsert
  if (stats.length > 0) {
    const { error: statsError } = await supabase
      .from("player_game_stats")
      .upsert(stats, { onConflict: "game_id,player_id" });
    if (statsError) throw statsError;
  }

  // games テーブルを更新
  const { error: gameError } = await supabase
    .from("games")
    .update({
      status: "completed",
      result,
      score_team: scoreTeam,
      score_opponent: scoreOpponent,
      inning_scores: inningScores,
    })
    .eq("id", gameId);
  if (gameError) throw gameError;
}