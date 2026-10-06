/**
 * 成績自動集計ロジック（打撃・投手・守備）
 * React に依存しない純粋関数のみ
 */

import type { PlayByPlay, LineupEntry } from "@/types/scorebook";
import type { PlayerGameStats } from "@/types/index";
import { FIELDING_NUMBERS } from "@/lib/constants/baseball";
import { parseFieldingSequence } from "@/lib/scorebook/fielding-sequence";
import { fieldingNumberOf, type FieldersAtPlay } from "@/lib/scorebook/fielding-timeline";

// ============================================================
// 型定義
// ============================================================

export interface PlayerStatsAccumulator {
  player_id: string;
  // 打撃
  at_bats: number;
  hits: number;
  doubles: number;
  triples: number;
  home_runs: number;
  rbis: number;
  walks: number;
  strikeouts: number;
  stolen_bases: number;
  sacrifice_hits: number;
  sacrifice_flies: number;
  hit_by_pitch: number;
  // 投手
  outs_pitched: number;
  pitches_thrown: number;
  earned_runs: number;
  hits_allowed: number;
  walks_allowed: number;
  strikeouts_pitched: number;
  is_winning_pitcher: boolean;
  is_losing_pitcher: boolean;
  // 守備
  putouts: number;
  assists: number;
  errors: number;
}

function createEmptyAccumulator(playerId: string): PlayerStatsAccumulator {
  return {
    player_id: playerId,
    at_bats: 0,
    hits: 0,
    doubles: 0,
    triples: 0,
    home_runs: 0,
    rbis: 0,
    walks: 0,
    strikeouts: 0,
    stolen_bases: 0,
    sacrifice_hits: 0,
    sacrifice_flies: 0,
    hit_by_pitch: 0,
    outs_pitched: 0,
    pitches_thrown: 0,
    earned_runs: 0,
    hits_allowed: 0,
    walks_allowed: 0,
    strikeouts_pitched: 0,
    is_winning_pitcher: false,
    is_losing_pitcher: false,
    putouts: 0,
    assists: 0,
    errors: 0,
  };
}

// ============================================================
// calculateBattingStats
// ============================================================

/**
 * 打者別の打撃統計を集計する
 */
export function calculateBattingStats(
  plays: PlayByPlay[],
  playerId: string
): Pick<
  PlayerStatsAccumulator,
  | "at_bats"
  | "hits"
  | "doubles"
  | "triples"
  | "home_runs"
  | "rbis"
  | "walks"
  | "strikeouts"
  | "stolen_bases"
  | "sacrifice_hits"
  | "sacrifice_flies"
  | "hit_by_pitch"
> {
  let at_bats = 0;
  let hits = 0;
  let doubles = 0;
  let triples = 0;
  let home_runs = 0;
  let rbis = 0;
  let walks = 0;
  let strikeouts = 0;
  let stolen_bases = 0;
  let sacrifice_hits = 0;
  let sacrifice_flies = 0;
  let hit_by_pitch = 0;

  for (const play of plays) {
    // 相手打席（守備時の記録）は batter_id が自チーム投手のプレースホルダなので打撃成績から除外する
    if (play.is_opponent_play) continue;
    const isBatter = play.batter_id === playerId;

    if (isBatter) {
      switch (play.play_result) {
        // 安打系（打数にカウント）
        case "single":
          at_bats += 1;
          hits += 1;
          rbis += play.rbis;
          break;
        case "double":
          at_bats += 1;
          hits += 1;
          doubles += 1;
          rbis += play.rbis;
          break;
        case "triple":
          at_bats += 1;
          hits += 1;
          triples += 1;
          rbis += play.rbis;
          break;
        case "homerun":
          at_bats += 1;
          hits += 1;
          home_runs += 1;
          rbis += play.rbis;
          break;
        // アウト系（打数にカウント）
        case "groundout":
        case "flyout":
        case "lineout":
        case "popout":
        case "strikeout_swinging":
        case "strikeout_looking":
        case "double_play":
        case "dropped_third":
        case "fielders_choice":
        case "error":
          at_bats += 1;
          if (
            play.play_result === "strikeout_swinging" ||
            play.play_result === "strikeout_looking"
          ) {
            strikeouts += 1;
          }
          if (play.play_result === "error" || play.play_result === "fielders_choice") {
            rbis += play.rbis;
          }
          if (play.play_result === "double_play") {
            rbis += play.rbis;
          }
          break;
        // 四球・死球（打数にカウントしない）
        case "walk":
          walks += 1;
          rbis += play.rbis;
          break;
        case "intentional_walk":
          walks += 1;
          rbis += play.rbis;
          break;
        case "hit_by_pitch":
          hit_by_pitch += 1;
          rbis += play.rbis;
          break;
        // 犠打（打数にカウントしない）
        case "sacrifice_bunt":
          sacrifice_hits += 1;
          rbis += play.rbis;
          break;
        // 犠飛（打数にカウントしない）
        case "sacrifice_fly":
          sacrifice_flies += 1;
          rbis += play.rbis;
          break;
        // 走者のプレー（盗塁・盗塁死・牽制死・暴投・捕逸・牽制悪送球）は打席結果ではないため、打者としてはカウントしない
        // （batter_id には走者が入る）。暴投・捕逸・牽制死・牽制悪送球は盗塁・盗塁死にも数えず、生還しても打点は付かない
        case "stolen_base":
        case "caught_stealing":
        case "picked_off":
        case "wild_pitch":
        case "passed_ball":
        case "pickoff_error":
        case "wild_pitch_advance":
          break;
        // 相手投手交代は特殊プレー（打席結果ではない）
        case "opponent_pitcher_change":
          break;
      }
    }

    // 盗塁：batter_id に入っている走者に付ける
    if (play.play_result === "stolen_base" && play.batter_id === playerId) {
      stolen_bases += 1;
    }
  }

  return {
    at_bats,
    hits,
    doubles,
    triples,
    home_runs,
    rbis,
    walks,
    strikeouts,
    stolen_bases,
    sacrifice_hits,
    sacrifice_flies,
    hit_by_pitch,
  };
}

// ============================================================
// calculatePitchingStats
// ============================================================

/**
 * 投手別の投球統計を集計する
 *
 * 対象は守備時に記録した相手打席（is_opponent_play = true）のみ。
 * 自チーム攻撃時のプレーにも pitcher_id（当時の自チーム投手）が入っているが、
 * それは相手投手が投げた打席なので投手成績には含めない。
 */
export function calculatePitchingStats(
  plays: PlayByPlay[],
  pitcherId: string
): Pick<
  PlayerStatsAccumulator,
  | "outs_pitched"
  | "pitches_thrown"
  | "earned_runs"
  | "hits_allowed"
  | "walks_allowed"
  | "strikeouts_pitched"
> {
  let outs_pitched = 0;
  let pitches_thrown = 0;
  let earned_runs = 0;
  let hits_allowed = 0;
  let walks_allowed = 0;
  let strikeouts_pitched = 0;

  for (const play of plays) {
    if (!play.is_opponent_play) continue;
    if (play.pitcher_id !== pitcherId) continue;

    // 投球数
    pitches_thrown += play.pitch_count;

    // アウト数（outs_after - outs_before ただし3アウト目のイニング跨ぎは除く）。
    // 相手走者の盗塁阻止・牽制死（アウト +1 のプレー）もここで数える
    const outsBefore = play.outs_before;
    const outsAfter = play.outs_after;
    if (outsBefore < 3) {
      outs_pitched += outsAfter - outsBefore;
    }

    // 被安打
    switch (play.play_result) {
      case "single":
      case "double":
      case "triple":
      case "homerun":
        hits_allowed += 1;
        break;
    }

    // 失点（rbis には「+1点」操作で紐づけた相手の得点が入る）。
    // エラーで出塁した打席・失策が記録された打席・捕逸（捕手の記録上の失策に当たる）・
    // 牽制悪送球（失策）で入った得点は自責点に含めない（簡易判定）。暴投で入った得点は自責点に含める
    if (
      !play.error_by &&
      play.play_result !== "error" &&
      play.play_result !== "passed_ball" &&
      play.play_result !== "pickoff_error"
    ) {
      earned_runs += play.rbis;
    }

    // 与四球（死球含む）
    switch (play.play_result) {
      case "walk":
      case "intentional_walk":
      case "hit_by_pitch":
        walks_allowed += 1;
        break;
    }

    // 奪三振
    if (
      play.play_result === "strikeout_swinging" ||
      play.play_result === "strikeout_looking"
    ) {
      strikeouts_pitched += 1;
    }
  }

  return {
    outs_pitched,
    pitches_thrown,
    earned_runs,
    hits_allowed,
    walks_allowed,
    strikeouts_pitched,
  };
}

// ============================================================
// calculateFieldingStats
// ============================================================

/**
 * 選手のポジション番号を取得する
 * ラインナップエントリから逆引きするか、守備番号マップを参照する
 */
function getFieldingNumber(
  playerId: string,
  lineup: LineupEntry[]
): number | null {
  const entry = lineup.find((e) => e.player_id === playerId);
  if (!entry || !entry.position) return null;
  return FIELDING_NUMBERS[entry.position] ?? null;
}

/** 三振（守備経過の入力なし）の刺殺は捕手（守備番号 2）に付ける */
const STRIKEOUT_PUTOUT = { putout: FIELDING_NUMBERS.C, assists: [] as number[], errors: [] as number[] };

/**
 * 相手の打席の守備経過を解析する
 * "6-4-3" → 補殺 6・4、刺殺 3。"4-3E" → 補殺 4、失策 3。"1E-3" → 失策 1。
 * 三振で守備経過がなければ捕手の刺殺（振り逃げは打者が出塁するので対象外）
 */
function parsePlayFielding(play: PlayByPlay): ReturnType<typeof parseFieldingSequence> | null {
  if (play.fielding_sequence) return parseFieldingSequence(play.fielding_sequence);
  if (play.play_result === "strikeout_swinging" || play.play_result === "strikeout_looking") {
    return STRIKEOUT_PUTOUT;
  }
  return null;
}

/**
 * 守備別の守備統計を集計する
 *
 * 守備経過の守備番号は、そのプレーの時点でその守備位置にいた選手に割り当てる
 * （fieldersByPlay。resolveFieldersByPlay で守備位置の変更・選手交代を反映して求める。添字は plays と同じ）。
 * fieldersByPlay を渡さない場合は、打順表（lineup）の守備位置で割り当てる
 */
export function calculateFieldingStats(
  plays: PlayByPlay[],
  playerId: string,
  lineup: LineupEntry[],
  fieldersByPlay?: readonly FieldersAtPlay[]
): Pick<PlayerStatsAccumulator, "putouts" | "assists" | "errors"> {
  let putouts = 0;
  let assists = 0;
  let errors = 0;

  const lineupFieldingNumber = getFieldingNumber(playerId, lineup);

  plays.forEach((play, index) => {
    // 守備成績は自チーム守備時（相手の打席）のプレーからのみ集計する。
    // 自チーム攻撃時の fielding_sequence は相手野手の守備番号なので、
    // 同じ守備番号の自チーム選手に刺殺・補殺が付かないようにする
    if (!play.is_opponent_play) return;

    // このプレーの時点の守備番号（守備に就いていなければ null）
    const fielders = fieldersByPlay?.[index];
    const fieldingNumber = fielders ? fieldingNumberOf(fielders, playerId) : lineupFieldingNumber;

    const parsed = parsePlayFielding(play);
    const isErrorInSequence =
      parsed !== null && fieldingNumber !== null && parsed.errors.includes(fieldingNumber);

    // 失策（error_by の選手、または守備経過で E の付いた守備位置の選手。同じプレーで両方に当たっても1つ）
    if (play.error_by === playerId || isErrorInSequence) {
      errors += 1;
    }

    // 刺殺・補殺（打席結果のほか、相手走者の牽制死の守備経過も含む）。
    // 牽制悪送球はアウトが成立していないため、守備経過は失策だけに使い、刺殺・補殺は付けない
    if (parsed !== null && fieldingNumber !== null && play.play_result !== "pickoff_error") {
      if (parsed.putout === fieldingNumber) {
        putouts += 1;
      }
      if (parsed.assists.includes(fieldingNumber)) {
        assists += 1;
      }
    }
  });

  return { putouts, assists, errors };
}

// ============================================================
// aggregateAllStats
// ============================================================

/**
 * ラインナップの全選手分の成績を一括集計する
 *
 * @param fieldersByPlay プレー時点の守備位置（resolveFieldersByPlay。守備成績の割り当てに使う）
 */
export function aggregateAllStats(
  plays: PlayByPlay[],
  lineup: LineupEntry[],
  fieldersByPlay?: readonly FieldersAtPlay[]
): PlayerStatsAccumulator[] {
  return lineup.map((entry) => {
    const playerId = entry.player_id;

    const batting = calculateBattingStats(plays, playerId);
    const pitching = calculatePitchingStats(plays, playerId);
    const fielding = calculateFieldingStats(plays, playerId, lineup, fieldersByPlay);

    const result: PlayerStatsAccumulator = {
      player_id: playerId,
      ...batting,
      ...pitching,
      is_winning_pitcher: false,
      is_losing_pitcher: false,
      ...fielding,
    };
    return result;
  });
}

// ============================================================
// toPlayerGameStats
// ============================================================

/**
 * PlayerStatsAccumulator を PlayerGameStats に変換する
 * innings_pitched = outs_pitched / 3
 *   小数部分は .1/.2 で表現（1アウト=0.1、2アウト=0.2）
 */
export function toPlayerGameStats(
  acc: PlayerStatsAccumulator,
  gameId: string,
  teamId: string
): Omit<PlayerGameStats, "id" | "created_at" | "updated_at" | "player" | "players"> {
  const wholeInnings = Math.floor(acc.outs_pitched / 3);
  const remainingOuts = acc.outs_pitched % 3;
  const innings_pitched = wholeInnings + remainingOuts / 10;

  return {
    game_id: gameId,
    team_id: teamId,
    player_id: acc.player_id,
    // 打撃
    at_bats: acc.at_bats,
    hits: acc.hits,
    doubles: acc.doubles,
    triples: acc.triples,
    home_runs: acc.home_runs,
    rbis: acc.rbis,
    walks: acc.walks,
    strikeouts: acc.strikeouts,
    stolen_bases: acc.stolen_bases,
    sacrifice_hits: acc.sacrifice_hits,
    // 守備
    putouts: acc.putouts,
    assists: acc.assists,
    errors: acc.errors,
    // 投手
    innings_pitched,
    pitches_thrown: acc.pitches_thrown,
    earned_runs: acc.earned_runs,
    hits_allowed: acc.hits_allowed,
    walks_allowed: acc.walks_allowed,
    strikeouts_pitched: acc.strikeouts_pitched,
    is_winning_pitcher: acc.is_winning_pitcher,
    is_losing_pitcher: acc.is_losing_pitcher,
  };
}

// createEmptyAccumulator を外部からも使えるようにエクスポート
export { createEmptyAccumulator };
