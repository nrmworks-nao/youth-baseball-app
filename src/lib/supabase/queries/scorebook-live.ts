import { supabase } from "@/lib/supabase/client";
import type {
  PlayByPlay,
  PlayResult,
  InningHalf,
  RunnerState,
  Substitution,
} from "@/types/scorebook";
import type { InningScore, PlayerGameStats, GameResult } from "@/types";
import { PLAY_RESULTS } from "@/lib/constants/baseball";
import type { StatOrderPlay } from "@/lib/utils/game-stat-order";

// game_play_by_play テーブルの実カラム名（DB スキーマ）。
// TypeScript 型 PlayByPlay のフィールド名とは異なる（result vs play_result 等）ため
// rowToPlayByPlay() / playByPlayToRow() で双方向に正規化する。
interface PlayByPlayRow {
  id: string;
  game_id: string;
  team_id: string;
  inning: number;
  half: InningHalf;
  play_number: number;
  batter_id: string;
  pitcher_id: string;
  batting_order: number;
  result: PlayResult;
  result_detail: string | null;
  bases_reached: number | null;
  rbi: number;
  scored: boolean;
  stolen_bases: number;
  caught_stealing: boolean | null;
  balls: number;
  strikes: number;
  pitch_count: number;
  pitch_sequence: string | null;
  fielding_sequence: string | null;
  error_by: string | null;
  outs_on_play: number;
  outs_after: number;
  runners_before: RunnerState | null;
  runners_after: RunnerState | null;
  score_team_after: number | null;
  score_opponent_after: number | null;
  /** 相手チームの打席（20260910000002 で追加。列がない環境では undefined） */
  is_opponent_play?: boolean | null;
  created_at: string;
  batter?: { id: string; name: string; number: number } | null;
  pitcher?: { id: string; name: string; number: number } | null;
}

const EMPTY_RUNNERS: RunnerState = { first: null, second: null, third: null };

/**
 * result_detail が守備経過（"6-4-3" 形式。失策は "1E-3" のように E 付き）かどうか。それ以外は補足（notes）として扱う
 */
function looksLikeFieldingSequence(value: string | null): value is string {
  return value != null && /^\d+E?(-\d+E?)*$/.test(value);
}

/**
 * game_play_by_play の行（打者・投手を埋め込んだもの）を PlayByPlay にする
 * （getPlayByPlays と、ホーム画面の get_home_summary の結果で共通）
 */
export function toPlayByPlays(rows: unknown[]): PlayByPlay[] {
  return (rows as PlayByPlayRow[]).map(rowToPlayByPlay);
}

function rowToPlayByPlay(row: PlayByPlayRow): PlayByPlay {
  // result_detail は旧行では fielding_sequence の複製、特殊プレー（相手投手交代・相手走者のプレー）では補足文字列
  const fieldingDetail = looksLikeFieldingSequence(row.result_detail) ? row.result_detail : null;
  const notes =
    row.result_detail != null && !looksLikeFieldingSequence(row.result_detail)
      ? row.result_detail
      : undefined;
  return {
    id: row.id,
    game_id: row.game_id,
    team_id: row.team_id,
    inning: row.inning,
    inning_half: row.half,
    play_number: row.play_number,
    batter_id: row.batter_id,
    pitcher_id: row.pitcher_id,
    batting_order: row.batting_order,
    play_result: row.result,
    balls_before: row.balls,
    strikes_before: row.strikes,
    outs_before: Math.max(0, row.outs_after - row.outs_on_play),
    runners_before: row.runners_before ?? EMPTY_RUNNERS,
    runners_after: row.runners_after ?? EMPTY_RUNNERS,
    outs_after: row.outs_after,
    score_team_after: row.score_team_after ?? 0,
    score_opponent_after: row.score_opponent_after ?? 0,
    rbis: row.rbi,
    pitch_count: row.pitch_count,
    fielding_sequence: row.fielding_sequence ?? fieldingDetail ?? undefined,
    error_by: row.error_by ?? undefined,
    notes,
    is_opponent_play: row.is_opponent_play ?? false,
    created_at: row.created_at,
    batter: row.batter ?? undefined,
    pitcher: row.pitcher ?? undefined,
  };
}

// 打席結果から DB-only な派生フィールドを算出する。
// 走者のプレーのうち stolen_bases / caught_stealing に数えるのは盗塁・盗塁死のみ
// （暴投・捕逸・牽制悪送球による進塁と牽制死は数えない。bases_reached も 0）。
function derivedFromResult(result: PlayResult, rbis: number) {
  const info = PLAY_RESULTS[result];
  const bases = info?.bases ?? 0;
  return {
    bases_reached: bases,
    scored: result === "homerun" || rbis >= 1 && bases >= 4,
    stolen_bases: result === "stolen_base" ? 1 : 0,
    caught_stealing: result === "caught_stealing",
  };
}

// TypeScript 型 → DB カラム名に変換。INSERT 用。
// 注意: id / created_at / updated_at は DB がデフォルト生成するため含めない。
type PlayByPlayInsert = Omit<
  PlayByPlayRow,
  "id" | "created_at" | "batter" | "pitcher"
>;

function playByPlayToRow(
  play: Omit<PlayByPlay, "id" | "created_at">
): PlayByPlayInsert {
  const derived = derivedFromResult(play.play_result, play.rbis);
  return {
    game_id: play.game_id,
    team_id: play.team_id,
    inning: play.inning,
    half: play.inning_half,
    play_number: play.play_number,
    batter_id: play.batter_id,
    pitcher_id: play.pitcher_id,
    batting_order: play.batting_order,
    result: play.play_result,
    // 補足（相手投手名・相手走者のいた塁）があればそれを、なければ守備経過を result_detail に残す
    // （相手走者の牽制死・牽制悪送球は補足と守備経過の両方を持つ。守備経過は fielding_sequence 列から読み戻す）
    result_detail: play.notes ?? play.fielding_sequence ?? null,
    bases_reached: derived.bases_reached,
    rbi: play.rbis,
    scored: derived.scored,
    stolen_bases: derived.stolen_bases,
    caught_stealing: derived.caught_stealing,
    balls: play.balls_before,
    strikes: play.strikes_before,
    pitch_count: play.pitch_count,
    pitch_sequence: null,
    fielding_sequence: play.fielding_sequence ?? null,
    error_by: play.error_by ?? null,
    outs_on_play: Math.max(0, play.outs_after - play.outs_before),
    outs_after: play.outs_after,
    runners_before: play.runners_before,
    runners_after: play.runners_after,
    score_team_after: play.score_team_after,
    score_opponent_after: play.score_opponent_after,
    // 自チームの打席では列を送らない（is_opponent_play 列が未適用の環境でも保存できるようにする）
    ...(play.is_opponent_play ? { is_opponent_play: true } : {}),
  };
}

/** プレーバイプレーを INSERT */
export async function savePlayByPlay(
  play: Omit<PlayByPlay, "id" | "created_at">
): Promise<PlayByPlay> {
  const { data, error } = await supabase
    .from("game_play_by_play")
    .insert(playByPlayToRow(play))
    .select()
    .single();
  if (error) throw error;
  return rowToPlayByPlay(data as PlayByPlayRow);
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

/**
 * 登板順の決定に使う相手打席の行（投手・イニング・プレー番号のみ）を取得する
 * （試合詳細の投手成績を登板した順に並べるため。src/lib/utils/game-stat-order.ts の buildPitchingOrder に渡す）
 */
export async function getOpponentPlayPitchers(gameId: string): Promise<StatOrderPlay[]> {
  const { data, error } = await supabase
    .from("game_play_by_play")
    .select("inning, play_number, pitcher_id, is_opponent_play, created_at")
    .eq("game_id", gameId)
    .eq("is_opponent_play", true)
    .order("inning", { ascending: true })
    .order("play_number", { ascending: true })
    .overrideTypes<StatOrderPlay[], { merge: false }>();
  if (error) throw error;
  return data ?? [];
}

/**
 * 相手打席行の得点（rbi）と直後の相手スコアを更新する
 * （守備時の「+1点 / −1点」操作を、同じ半イニングの直近の相手打席に紐づけて投手の失点として残す）
 */
export async function updatePlayByPlayRuns(
  playId: string,
  rbis: number,
  scoreOpponentAfter: number
) {
  const { error } = await supabase
    .from("game_play_by_play")
    .update({ rbi: rbis, score_opponent_after: scoreOpponentAfter })
    .eq("id", playId);
  if (error) throw error;
}

/** Undo用に最後のプレーを削除 */
export async function deletePlayByPlay(playId: string) {
  const { error } = await supabase
    .from("game_play_by_play")
    .delete()
    .eq("id", playId);
  if (error) throw error;
}

// game_substitutions テーブルの実カラム名（DB スキーマ）。
// TypeScript 型 Substitution のフィールド名とは異なる（inning_half → half、
// substitution_type → sub_type、batting_order → new_batting_order、position → new_position）ため
// rowToSubstitution() / substitutionToRow() で双方向に正規化する。
// 型のまま INSERT すると 42703（存在しないカラム）で選手交代の保存に失敗する。
interface SubstitutionRow {
  id: string;
  game_id: string;
  team_id: string;
  inning: number;
  half: InningHalf;
  player_out_id: string;
  player_in_id: string;
  sub_type: Substitution["substitution_type"];
  new_batting_order: number | null;
  new_position: string | null;
  created_at: string;
}

type SubstitutionInsert = Omit<SubstitutionRow, "id" | "created_at">;

/**
 * game_substitutions の行を Substitution にする
 * （getSubstitutions と、ホーム画面の get_home_summary の結果で共通）
 */
export function toSubstitutions(rows: unknown[]): Substitution[] {
  return (rows as SubstitutionRow[]).map(rowToSubstitution);
}

function rowToSubstitution(row: SubstitutionRow): Substitution {
  return {
    id: row.id,
    game_id: row.game_id,
    team_id: row.team_id,
    inning: row.inning,
    inning_half: row.half,
    substitution_type: row.sub_type,
    player_out_id: row.player_out_id,
    player_in_id: row.player_in_id,
    batting_order: row.new_batting_order ?? undefined,
    position: row.new_position ?? undefined,
    created_at: row.created_at,
  };
}

function substitutionToRow(
  sub: Omit<Substitution, "id" | "created_at">
): SubstitutionInsert {
  return {
    game_id: sub.game_id,
    team_id: sub.team_id,
    inning: sub.inning,
    half: sub.inning_half,
    player_out_id: sub.player_out_id,
    player_in_id: sub.player_in_id,
    sub_type: sub.substitution_type,
    new_batting_order: sub.batting_order ?? null,
    new_position: sub.position ?? null,
  };
}

/**
 * 1回の操作の選手交代（複数人の守備位置の変更など）を1つの INSERT 文でまとめて保存する
 * （全行が保存されるか、1行も保存されないかのどちらか。同じ文の行は created_at が同じになり、
 *   それを1つの交代として扱う。src/lib/scorebook/position-change.ts）
 */
export async function saveSubstitutionGroup(
  subs: Array<Omit<Substitution, "id" | "created_at">>
): Promise<Substitution[]> {
  const { data, error } = await supabase
    .from("game_substitutions")
    .insert(subs.map(substitutionToRow))
    .select();
  if (error) throw error;
  return (data as SubstitutionRow[]).map(rowToSubstitution);
}

/** 選手交代記録を削除する（1回の操作の行をまとめて取り消す。1つの DELETE 文） */
export async function deleteSubstitutions(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const { data, error } = await supabase
    .from("game_substitutions")
    .delete()
    .in("id", ids)
    .select("id");
  if (error) throw error;
  // RLS で削除できなかった行はエラーにならず0件になるため、件数で確かめる（画面だけ戻るのを防ぐ）
  if ((data ?? []).length !== ids.length) {
    throw Object.assign(new Error("substitution delete mismatch"), { code: "42501" });
  }
}

/** 選手交代記録を全取得 */
export async function getSubstitutions(gameId: string): Promise<Substitution[]> {
  const { data, error } = await supabase
    .from("game_substitutions")
    .select("*")
    .eq("game_id", gameId)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });
  if (error) throw error;
  return (data as SubstitutionRow[]).map(rowToSubstitution);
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
      // ライブ入力中の現在位置・カウントは終了時にクリアする
      live_inning: null,
      live_half: null,
      live_balls: 0,
      live_strikes: 0,
    })
    .eq("id", gameId);
  if (gameError) throw gameError;
}