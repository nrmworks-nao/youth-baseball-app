import { supabase } from "@/lib/supabase/client";
import { orderGamesByDateTimeDesc } from "@/lib/supabase/game-order";
import { normalizeInningScores } from "@/lib/utils/inning-scores";
import type { GameRecordRow } from "@/lib/utils/game-records";
import type {
  Game,
  GameLineup,
  InningScore,
  PlayerGameStats,
  ScorebookImage,
} from "@/types";

/**
 * 取得した試合行の inning_scores を正規化する
 * （旧形式のオブジェクトが混在しているため、取得境界で InningScore[] に揃える）
 */
function withNormalizedInningScores(game: Game): Game {
  return { ...game, inning_scores: normalizeInningScores(game.inning_scores) };
}

/**
 * 試合一覧取得
 * 並び順: 試合日の降順 → 同日内は開始時間の降順（開始時間なしは同日の末尾）→ 登録日時の降順
 */
export async function getGames(teamId: string) {
  const { data, error } = await orderGamesByDateTimeDesc(
    supabase.from("games").select("*").eq("team_id", teamId),
    // 同じ日時の試合の並びを登録日時で安定させる
    { tiebreak: { column: "created_at" } }
  );
  if (error) throw error;
  return (data as Game[]).map(withNormalizedInningScores);
}

/** ダッシュボード表示用の試合要約（進行中・最新結果） */
export type GameSummary = Pick<
  Game,
  | "id"
  | "opponent_name"
  | "game_date"
  | "start_time"
  | "game_type"
  | "status"
  | "result"
  | "score_team"
  | "score_opponent"
  | "is_home"
>;

/** GameSummary の取得列（型の Pick と一致させる。列を増減する場合は両方を更新する） */
const GAME_SUMMARY_COLUMNS =
  "id, opponent_name, game_date, start_time, game_type, status, result, score_team, score_opponent, is_home";

/**
 * ホーム画面のライブスコアボード用の進行中試合
 * （GameSummary + ライブ入力の現在位置・イニング別得点。rebuildStateFromPlays の入力（LiveGameSource）を満たす）
 */
export type LiveGameSummary = GameSummary &
  Pick<
    Game,
    "team_id" | "total_innings" | "live_inning" | "live_half" | "live_balls" | "live_strikes"
  > & {
    /** 取得境界で normalizeInningScores により正規化済み */
    inning_scores: InningScore[];
  };

/** LiveGameSummary の取得列（型と一致させる。列を増減する場合は両方を更新する） */
const LIVE_GAME_COLUMNS = `${GAME_SUMMARY_COLUMNS}, team_id, total_innings, live_inning, live_half, live_balls, live_strikes, inning_scores`;

/**
 * 進行中（status = in_progress）の試合一覧を取得する（ホーム画面のライブスコアボード用）
 * 並び順は試合一覧（getGames）と同じ: 試合日の降順 → 同日内は開始時間の降順（開始時間なしは同日の末尾）→ 登録日時の降順
 */
export async function getInProgressGames(teamId: string): Promise<LiveGameSummary[]> {
  const { data, error } = await orderGamesByDateTimeDesc(
    supabase
      .from("games")
      .select(LIVE_GAME_COLUMNS)
      .eq("team_id", teamId)
      .eq("status", "in_progress"),
    { tiebreak: { column: "created_at" } }
  );
  if (error) throw error;
  const rows = (data ?? []) as Array<
    Omit<LiveGameSummary, "inning_scores"> & { inning_scores: unknown }
  >;
  // inning_scores は旧形式（オブジェクト）が混在するため取得境界で正規化する
  return rows.map((row) => ({
    ...row,
    inning_scores: normalizeInningScores(row.inning_scores),
  }));
}

/**
 * 最新の完了試合（status = completed）を取得する（ダッシュボード用）
 * 並び順は試合一覧（getGames）と同じ: 試合日の降順 → 同日内は開始時間の降順（開始時間なしは同日の末尾）→ 登録日時の降順。
 * limit はこの順番の先頭から適用されるため、同日に複数試合があれば開始時間の遅い試合が「最新」になる。
 */
export async function getRecentCompletedGames(
  teamId: string,
  limit = 3
): Promise<GameSummary[]> {
  const { data, error } = await orderGamesByDateTimeDesc(
    supabase
      .from("games")
      .select(GAME_SUMMARY_COLUMNS)
      .eq("team_id", teamId)
      .eq("status", "completed"),
    // 同じ日時の試合の並びを登録日時で安定させる
    { tiebreak: { column: "created_at" } }
  ).limit(limit);
  if (error) throw error;
  return (data ?? []) as GameSummary[];
}

/** GameRecordRow の取得列（型と一致させる。列を増減する場合は両方を更新する） */
const GAME_RECORD_COLUMNS =
  "id, opponent_name, game_date, game_type, result, score_team, score_opponent, tournament_name";

/**
 * 対戦成績の集計元となる試合（result が入力済み）を取得する
 * 並び順は試合一覧（getGames）と同じ: 試合日の降順 → 同日内は開始時間の降順（開始時間なしは同日の末尾）→ 登録日時の降順
 * （対戦チーム別のグループ化・集計はクライアント側の aggregateGamesByOpponent で行う）
 *
 * 試合編集画面で結果を手入力した試合は status が scheduled のままになることがあるため、
 * status では絞らず result の有無だけで判定する。
 */
export async function getGameRecordsByOpponent(teamId: string): Promise<GameRecordRow[]> {
  const { data, error } = await orderGamesByDateTimeDesc(
    supabase
      .from("games")
      .select(GAME_RECORD_COLUMNS)
      .eq("team_id", teamId)
      .not("result", "is", null),
    // 同じ日時の試合の並びを登録日時で安定させる
    { tiebreak: { column: "created_at" } }
  );
  if (error) throw error;
  return (data ?? []) as GameRecordRow[];
}

/** 試合詳細取得 */
export async function getGame(gameId: string) {
  const { data, error } = await supabase
    .from("games")
    .select("*")
    .eq("id", gameId)
    .single();
  if (error) throw error;
  return withNormalizedInningScores(data as Game);
}

/** 試合作成 */
export async function createGame(data: {
  team_id: string;
  opponent_name: string;
  game_date: string;
  start_time?: string;
  venue?: string;
  game_type: string;
  /** 大会名（大会のときのみ。列未適用の環境で失敗しないよう、値があるときだけ渡す） */
  tournament_name?: string;
  result?: string;
  score_team?: number;
  score_opponent?: number;
  inning_scores?: InningScore[];
  notes?: string;
  created_by: string;
  total_innings?: number;
  is_home?: boolean;
  status?: "scheduled" | "in_progress" | "completed" | "cancelled";
}) {
  const { data: game, error } = await supabase
    .from("games")
    .insert(data)
    .select()
    .single();
  if (error) throw error;
  return withNormalizedInningScores(game as Game);
}

/** 試合更新 */
export async function updateGame(
  gameId: string,
  data: Partial<{
    opponent_name: string;
    game_date: string;
    /** null で開始時間をクリアする */
    start_time: string | null;
    venue: string;
    game_type: string;
    /** 大会名（null でクリア） */
    tournament_name: string | null;
    result: string;
    score_team: number;
    score_opponent: number;
    inning_scores: InningScore[];
    notes: string;
    /** 規定イニング数 */
    total_innings: number;
    /** 自チームが後攻なら true */
    is_home: boolean;
    status: "scheduled" | "in_progress" | "completed" | "cancelled";
    /** ライブ入力中の現在位置（終了時は null でクリア） */
    live_inning: number | null;
    live_half: "top" | "bottom" | null;
    /** 進行中の打席のボール数（0〜3）・ストライク数（0〜2） */
    live_balls: number;
    live_strikes: number;
  }>
) {
  const { data: game, error } = await supabase
    .from("games")
    .update(data)
    .eq("id", gameId)
    .select()
    .single();
  if (error) throw error;
  return withNormalizedInningScores(game as Game);
}

/**
 * 試合を削除する
 * 関連データ（game_lineups / game_scorebook_images / player_game_stats / game_play_by_play /
 * game_substitutions）は ON DELETE CASCADE で自動削除され、best_plays / head_to_head_records の
 * game_id は ON DELETE SET NULL で参照だけが外れる（削除権限は games_delete、20260907000002）
 */
export async function deleteGame(gameId: string) {
  const { error } = await supabase
    .from("games")
    .delete()
    .eq("id", gameId);
  if (error) throw error;
}

/** スタメン・打順取得 */
export async function getGameLineups(gameId: string) {
  const { data, error } = await supabase
    .from("game_lineups")
    .select("*, players!player_id(id, name, number, position)")
    .eq("game_id", gameId)
    .order("batting_order", { ascending: true });
  if (error) throw error;
  return data as GameLineup[];
}

/** スタメン登録 */
export async function upsertGameLineup(data: {
  game_id: string;
  team_id: string;
  player_id: string;
  batting_order?: number;
  position?: string;
  is_starter?: boolean;
  /** この試合の背番号（未指定なら列を送らず NULL のまま = players.number を使う） */
  game_number?: number;
}) {
  // game_number は列未適用の環境でも保存できるよう、値があるときだけ送る
  const { game_number, ...rest } = data;
  const row = game_number != null ? { ...rest, game_number } : rest;
  const { error } = await supabase
    .from("game_lineups")
    .upsert(row, { onConflict: "game_id,player_id" });
  if (error) throw error;
}

/** 選手成績取得（試合単位） */
export async function getGameStats(gameId: string) {
  const { data, error } = await supabase
    .from("player_game_stats")
    .select("*, players!player_id(id, name, number, position)")
    .eq("game_id", gameId);
  if (error) throw error;
  return data as PlayerGameStats[];
}

/** 選手成績登録・更新 */
export async function upsertPlayerGameStats(data: {
  game_id: string;
  team_id: string;
  player_id: string;
  at_bats?: number;
  hits?: number;
  doubles?: number;
  triples?: number;
  home_runs?: number;
  rbis?: number;
  walks?: number;
  strikeouts?: number;
  stolen_bases?: number;
  sacrifice_hits?: number;
  putouts?: number;
  assists?: number;
  errors?: number;
  innings_pitched?: number;
  pitches_thrown?: number;
  earned_runs?: number;
  hits_allowed?: number;
  walks_allowed?: number;
  strikeouts_pitched?: number;
  is_winning_pitcher?: boolean;
  is_losing_pitcher?: boolean;
}) {
  const { error } = await supabase
    .from("player_game_stats")
    .upsert(data, { onConflict: "game_id,player_id" });
  if (error) throw error;
}

/** 試合ラインナップ削除（試合単位） */
export async function deleteGameLineups(gameId: string) {
  const { error } = await supabase
    .from("game_lineups")
    .delete()
    .eq("game_id", gameId);
  if (error) throw error;
}

/** スコアブック画像一覧取得 */
export async function getScorebookImages(gameId: string) {
  const { data, error } = await supabase
    .from("game_scorebook_images")
    .select("*")
    .eq("game_id", gameId)
    .order("sort_order", { ascending: true });
  if (error) throw error;
  return data as ScorebookImage[];
}

/** スコアブック画像削除 */
export async function deleteScorebookImage(imageId: string) {
  const { error } = await supabase
    .from("game_scorebook_images")
    .delete()
    .eq("id", imageId);
  if (error) throw error;
}
