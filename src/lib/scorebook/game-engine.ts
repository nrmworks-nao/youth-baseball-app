/**
 * ゲームエンジン（純粋関数群）
 * React に依存しない状態遷移ロジック
 */

import type {
  LiveGameState,
  LiveInningScore,
  LineupEntry,
  RunnerState,
  RunnerAdvance,
  PlayByPlay,
  PlayDetail,
  Substitution,
  InningHalf,
  TiebreakMode,
} from "@/types/scorebook";
import type { PlayResult, PitchResult } from "@/types/scorebook";
import type { Game, GameLineup, InningScore } from "@/types/index";
import { isValidErrorFieldingSequence } from "@/lib/scorebook/fielding-sequence";
import {
  isAtBatContinuingResult,
  isRunnerAdvanceResult,
  isRunnerPlayResult,
} from "@/lib/scorebook/play-kinds";

// ============================================================
// ヘルパー
// ============================================================

/** 走者状況から全 player_id を返す */
function runnersToList(runners: RunnerState): (string | null)[] {
  return [runners.first, runners.second, runners.third];
}

const EMPTY_RUNNERS: RunnerState = { first: null, second: null, third: null };

/**
 * 指定の表裏で自チームが攻撃中かどうか
 * 先攻（isHome=false）は表、後攻（isHome=true）は裏が自チームの攻撃
 */
export function isTeamBatting(half: InningHalf, isHome: boolean): boolean {
  return (half === "top" && !isHome) || (half === "bottom" && isHome);
}

/** 半イニングの通し番号（1回表=0, 1回裏=1, 2回表=2, ...）。時系列比較用 */
function halfIndex(inning: number, half: InningHalf): number {
  return (inning - 1) * 2 + (half === "bottom" ? 1 : 0);
}

/** 通し番号から (inning, half) に戻す */
function halfFromIndex(index: number): { inning: number; half: InningHalf } {
  return {
    inning: Math.floor(index / 2) + 1,
    half: index % 2 === 0 ? "top" : "bottom",
  };
}

/** 次の半イニングを返す */
function nextHalf(inning: number, half: InningHalf): { inning: number; half: InningHalf } {
  return half === "top"
    ? { inning, half: "bottom" }
    : { inning: inning + 1, half: "top" };
}

/**
 * 現在の半イニング開始時点のスコア
 * （現在より前で最も新しいスナップショット。なければ 0-0）
 */
function getHalfStartScores(state: LiveGameState): {
  scoreTeam: number;
  scoreOpponent: number;
} {
  const current = halfIndex(state.currentInning, state.currentHalf);
  let latest: LiveInningScore | undefined;
  for (const s of state.inningScores) {
    if (halfIndex(s.inning, s.half) >= current) continue;
    if (!latest || halfIndex(s.inning, s.half) > halfIndex(latest.inning, latest.half)) {
      latest = s;
    }
  }
  return latest
    ? { scoreTeam: latest.scoreTeam, scoreOpponent: latest.scoreOpponent }
    : { scoreTeam: 0, scoreOpponent: 0 };
}

/** 現在の半イニングで入った得点（自チーム・相手） */
export function getCurrentHalfRuns(state: LiveGameState): {
  team: number;
  opponent: number;
} {
  const start = getHalfStartScores(state);
  return {
    team: Math.max(0, state.scoreTeam - start.scoreTeam),
    opponent: Math.max(0, state.scoreOpponent - start.scoreOpponent),
  };
}

/** 塁番号から RunnerState のキーへ変換 */
function baseToKey(base: 1 | 2 | 3): keyof RunnerState {
  if (base === 1) return "first";
  if (base === 2) return "second";
  return "third";
}

/** 現在の打者を取得 */
export function getCurrentBatter(state: LiveGameState): LineupEntry | undefined {
  const active = state.currentBattingOrder.filter((e) => e.is_active);
  if (active.length === 0) return undefined;
  return active[state.currentBatterIndex % active.length];
}

/** アクティブ選手のみのリストを返す */
function getActiveLineup(state: LiveGameState): LineupEntry[] {
  return state.currentBattingOrder.filter((e) => e.is_active);
}

/**
 * 指定した選手の打順に今いる出場中の選手が、出場中の並び（getActiveLineup）の何番目かを返す
 *
 * 交代で入った選手は打順表で退いた選手の直後に同じ打順で並ぶため（recordSubstitution）、
 * 同じ打順の選手は打順表で連続している。選手が交代で退いていれば、その連続した範囲にいる
 * 出場中の選手（代打・代走・再出場した選手など）の位置を返す。
 * 打順表にいない・打順が未設定（0 以下）で退いている・同じ打順に出場中の選手がいない場合は -1
 */
function findActiveIndexOfSlot(order: LineupEntry[], playerId: string): number {
  const start = order.findIndex((e) => e.player_id === playerId);
  if (start < 0) return -1;
  const activeIndexAt = (i: number) => order.slice(0, i).filter((e) => e.is_active).length;
  if (order[start].is_active) return activeIndexAt(start);

  const slot = order[start].batting_order;
  if (slot <= 0) return -1;
  let lo = start;
  while (lo > 0 && order[lo - 1].batting_order === slot) lo--;
  for (let i = lo; i < order.length && order[i].batting_order === slot; i++) {
    if (order[i].is_active) return activeIndexAt(i);
  }
  return -1;
}

/**
 * 打席が継続するプレー（打者が変わらない）かどうか
 * 盗塁・盗塁死・牽制死・暴投・捕逸・牽制悪送球は走者のプレー、相手投手交代は打席途中の特殊プレーで、いずれも打順を進めない
 */
export function isAtBatContinuing(result: PlayResult): boolean {
  return isAtBatContinuingResult(result);
}

/**
 * 走者のプレー（batter_id に走者が入る盗塁・暴投・捕逸・牽制悪送球）で、その走者が本塁に生還したか
 * （アウトにならないプレーで、プレー後の走者状況にいなければ生還。盗塁死・牽制死は常に false）
 */
export function isRunnerScoredOnPlay(
  // play_result は公開 API の行（文字列のまま）でも使えるよう string で受ける
  play: Pick<PlayByPlay, "batter_id" | "runners_after"> & { play_result: string }
): boolean {
  if (play.play_result !== "stolen_base" && !isRunnerAdvanceResult(play.play_result)) {
    return false;
  }
  const after = play.runners_after;
  return (
    after.first !== play.batter_id &&
    after.second !== play.batter_id &&
    after.third !== play.batter_id
  );
}

// ============================================================
// createInitialState
// ============================================================

/**
 * ラインナップから試合の初期状態を構築する
 */
export function createInitialState(
  gameId: string,
  teamId: string,
  lineup: LineupEntry[],
  totalInnings: number,
  isHome: boolean
): LiveGameState {
  const activeLineup = lineup.filter((e) => e.is_active);
  const sortedLineup = [...activeLineup].sort(
    (a, b) => a.batting_order - b.batting_order
  );

  // 先発投手を探す
  const startingPitcher = lineup.find((e) => e.position === "P" && e.is_active);

  return {
    gameId,
    teamId,
    currentInning: 1,
    currentHalf: "top" as InningHalf,
    outs: 0,
    balls: 0,
    strikes: 0,
    runners: { first: null, second: null, third: null },
    scoreTeam: 0,
    scoreOpponent: 0,
    inningScores: [],
    currentBatterIndex: 0,
    currentBattingOrder: sortedLineup,
    currentPitcherId: startingPitcher?.player_id ?? "",
    pitchCountInGame: 0,
    pitchesThisAtBat: 0,
    opponentPitcherId: "",
    opponentPitcherName: "",
    opponentPitchCount: 0,
    totalInnings,
    isHome,
    playNumber: 1,
    tiebreakMode: null,
  };
}

// ============================================================
// recordPitch
// ============================================================

/**
 * 投球を記録しカウントを更新する
 * 打席結果の確定は recordAtBatResult / recordOpponentAtBat で行う。
 * 3ストライク・4ボールになった場合の三振・四球の確定は呼び出し側（UI）が行う
 * （strikes が 3、balls が 4 になった状態を返す）。
 */
export function recordPitch(
  state: LiveGameState,
  pitchResult: PitchResult
): LiveGameState {
  let { balls, strikes } = state;
  let pitchesThisAtBat = state.pitchesThisAtBat;

  switch (pitchResult) {
    case "ball":
      balls = balls + 1;
      pitchesThisAtBat += 1;
      break;
    case "called_strike":
    case "swinging_strike":
      strikes = strikes + 1;
      pitchesThisAtBat += 1;
      break;
    case "foul":
      // 2ストライク後のファウルはカウントが増えない
      if (strikes < 2) strikes = strikes + 1;
      pitchesThisAtBat += 1;
      break;
    case "bunt_foul":
      // バントファウルは 2ストライクでも三振になるためカウントする
      strikes = strikes + 1;
      pitchesThisAtBat += 1;
      break;
    case "in_play":
      // in_play は recordAtBatResult で処理するためカウント変化なし
      break;
  }

  return { ...state, balls, strikes, pitchesThisAtBat };
}

// ============================================================
// recordAtBatResult
// ============================================================

/** 走者の自動進塁を計算する（detail.runner_advances がない場合のデフォルト） */
function calcDefaultAdvances(
  result: PlayResult,
  runners: RunnerState,
  batterId: string
): { advances: RunnerAdvance[]; newRunners: RunnerState; scored: number } {
  const advances: RunnerAdvance[] = [];
  let scored = 0;
  const newRunners: RunnerState = { first: null, second: null, third: null };

  switch (result) {
    case "single": {
      // 走者は全員 +1 塁進む（3塁走者は得点）
      if (runners.third) {
        advances.push({ runnerId: runners.third, fromBase: 3, toBase: 4 });
        scored += 1;
      }
      if (runners.second) {
        advances.push({ runnerId: runners.second, fromBase: 2, toBase: 3 });
        newRunners.third = runners.second;
      }
      if (runners.first) {
        advances.push({ runnerId: runners.first, fromBase: 1, toBase: 2 });
        newRunners.second = runners.first;
      }
      advances.push({ runnerId: batterId, fromBase: "batter", toBase: 1 });
      newRunners.first = batterId;
      break;
    }
    case "double": {
      // 走者は全員 +2 塁進む（2塁以上は得点）
      if (runners.third) {
        advances.push({ runnerId: runners.third, fromBase: 3, toBase: 4 });
        scored += 1;
      }
      if (runners.second) {
        advances.push({ runnerId: runners.second, fromBase: 2, toBase: 4 });
        scored += 1;
      }
      if (runners.first) {
        advances.push({ runnerId: runners.first, fromBase: 1, toBase: 3 });
        newRunners.third = runners.first;
      }
      advances.push({ runnerId: batterId, fromBase: "batter", toBase: 2 });
      newRunners.second = batterId;
      break;
    }
    case "triple": {
      // 走者は全員得点
      if (runners.third) {
        advances.push({ runnerId: runners.third, fromBase: 3, toBase: 4 });
        scored += 1;
      }
      if (runners.second) {
        advances.push({ runnerId: runners.second, fromBase: 2, toBase: 4 });
        scored += 1;
      }
      if (runners.first) {
        advances.push({ runnerId: runners.first, fromBase: 1, toBase: 4 });
        scored += 1;
      }
      advances.push({ runnerId: batterId, fromBase: "batter", toBase: 3 });
      newRunners.third = batterId;
      break;
    }
    case "homerun": {
      // 全員得点
      if (runners.third) {
        advances.push({ runnerId: runners.third, fromBase: 3, toBase: 4 });
        scored += 1;
      }
      if (runners.second) {
        advances.push({ runnerId: runners.second, fromBase: 2, toBase: 4 });
        scored += 1;
      }
      if (runners.first) {
        advances.push({ runnerId: runners.first, fromBase: 1, toBase: 4 });
        scored += 1;
      }
      advances.push({ runnerId: batterId, fromBase: "batter", toBase: 4 });
      scored += 1;
      break;
    }
    case "walk":
    case "intentional_walk":
    case "hit_by_pitch": {
      // 押し出し進塁のみ
      if (runners.third && runners.second && runners.first) {
        // 満塁：全員1塁進む（3塁走者が得点）
        advances.push({ runnerId: runners.third, fromBase: 3, toBase: 4 });
        scored += 1;
        advances.push({ runnerId: runners.second, fromBase: 2, toBase: 3 });
        newRunners.third = runners.second;
        advances.push({ runnerId: runners.first, fromBase: 1, toBase: 2 });
        newRunners.second = runners.first;
        advances.push({ runnerId: batterId, fromBase: "batter", toBase: 1 });
        newRunners.first = batterId;
      } else if (runners.first && runners.second) {
        // 1・2塁：2塁走者が3塁へ、1塁走者が2塁へ、打者が1塁
        advances.push({ runnerId: runners.second, fromBase: 2, toBase: 3 });
        newRunners.third = runners.third;
        advances.push({ runnerId: runners.first, fromBase: 1, toBase: 2 });
        newRunners.second = runners.second;
        advances.push({ runnerId: batterId, fromBase: "batter", toBase: 1 });
        newRunners.first = batterId;
        if (runners.third) newRunners.third = runners.third;
      } else if (runners.first) {
        // 1塁のみ塞がっている：1塁走者が2塁へ、打者が1塁
        advances.push({ runnerId: runners.first, fromBase: 1, toBase: 2 });
        newRunners.second = runners.first;
        advances.push({ runnerId: batterId, fromBase: "batter", toBase: 1 });
        newRunners.first = batterId;
        if (runners.second) newRunners.second = runners.second;
        if (runners.third) newRunners.third = runners.third;
      } else {
        // 1塁が空き：打者のみ1塁へ
        advances.push({ runnerId: batterId, fromBase: "batter", toBase: 1 });
        newRunners.first = batterId;
        if (runners.second) newRunners.second = runners.second;
        if (runners.third) newRunners.third = runners.third;
      }
      break;
    }
    case "error": {
      // エラーで打者1塁（走者は動かない、detailに任せる）
      advances.push({ runnerId: batterId, fromBase: "batter", toBase: 1 });
      newRunners.first = batterId;
      newRunners.second = runners.second;
      newRunners.third = runners.third;
      break;
    }
    case "fielders_choice": {
      // 野手選択：打者1塁（走者のうち1名がアウトになるのはdetailに任せる）
      advances.push({ runnerId: batterId, fromBase: "batter", toBase: 1 });
      newRunners.first = batterId;
      // 走者を保持（実際はdetailで上書き）
      newRunners.second = runners.second;
      newRunners.third = runners.third;
      break;
    }
    case "sacrifice_bunt": {
      // outs+1、走者は各1塁進む（実際の進塁はdetailに任せる）
      if (runners.third) {
        advances.push({ runnerId: runners.third, fromBase: 3, toBase: 4 });
        scored += 1;
      }
      if (runners.second) {
        advances.push({ runnerId: runners.second, fromBase: 2, toBase: 3 });
        newRunners.third = runners.second;
      }
      if (runners.first) {
        advances.push({ runnerId: runners.first, fromBase: 1, toBase: 2 });
        newRunners.second = runners.first;
      }
      // 打者はアウト（1塁には出ない）
      break;
    }
    case "dropped_third": {
      // 振り逃げ：打者1塁
      advances.push({ runnerId: batterId, fromBase: "batter", toBase: 1 });
      newRunners.first = batterId;
      newRunners.second = runners.second;
      newRunners.third = runners.third;
      break;
    }
    default: {
      // アウト系（groundout, flyout 等）は走者変化なし（detailに依存）
      newRunners.first = runners.first;
      newRunners.second = runners.second;
      newRunners.third = runners.third;
      break;
    }
  }

  return { advances, newRunners, scored };
}

/** runner_advances から走者状況を再構築する */
function applyRunnerAdvances(
  runnersBefore: RunnerState,
  advances: RunnerAdvance[]
): { newRunners: RunnerState; scored: number } {
  const newRunners: RunnerState = { ...runnersBefore };
  let scored = 0;

  // アウトになった走者を除去する
  for (const adv of advances) {
    if (adv.toBase === "out") {
      if (adv.fromBase !== "batter") {
        const key = baseToKey(adv.fromBase);
        if (newRunners[key] === adv.runnerId) {
          newRunners[key] = null;
        }
      }
    }
  }

  // 塁を空ける（from の位置を null にする）
  for (const adv of advances) {
    if (adv.toBase !== "out") {
      if (adv.fromBase !== "batter") {
        const key = baseToKey(adv.fromBase);
        if (newRunners[key] === adv.runnerId) {
          newRunners[key] = null;
        }
      }
    }
  }

  // 移動先に配置
  for (const adv of advances) {
    if (adv.toBase === 4) {
      scored += 1;
    } else if (adv.toBase !== "out") {
      const key = baseToKey(adv.toBase);
      newRunners[key] = adv.runnerId;
    }
  }

  return { newRunners, scored };
}

/** アウト数の増加を計算する */
function calcOutsAdded(result: PlayResult, advances: RunnerAdvance[]): number {
  let outsAdded = 0;

  // プレー結果によるアウト
  switch (result) {
    case "groundout":
    case "flyout":
    case "lineout":
    case "popout":
    case "strikeout_swinging":
    case "strikeout_looking":
    case "caught_stealing":
    case "picked_off":
    case "sacrifice_bunt":
    case "sacrifice_fly":
    case "fielders_choice":
      outsAdded = 1;
      break;
    case "double_play":
      outsAdded = 2;
      break;
    default:
      outsAdded = 0;
      break;
  }

  // runner_advances で "out" になった走者もカウント（fielders_choice 等）
  const runnerOuts = advances.filter((a) => a.toBase === "out").length;
  // fielders_choice はアウト数が1つ固定（打者or走者の1名がアウト）
  // double_play は2アウト
  // runner_advances のアウトは outsAdded と重複しないように扱う
  // ただし batter の fromBase が out になることはないため runner only outs を加算
  if (result === "fielders_choice") {
    // 野手選択: runner_advances でアウトになった走者分も含める
    outsAdded = Math.max(outsAdded, runnerOuts);
  } else {
    // その他はプレー結果ベースのアウト + 追加の走者アウト
    const batterIsOut = [
      "groundout",
      "flyout",
      "lineout",
      "popout",
      "strikeout_swinging",
      "strikeout_looking",
      "sacrifice_bunt",
      "sacrifice_fly",
      "double_play",
    ].includes(result);
    if (batterIsOut) {
      // 走者のアウトは double_play 等で既にカウント済みかも知れないので
      // runner_advances の走者アウトをそのまま追加
      // ただし double_play は outsAdded=2 なので batter アウト + 1 走者アウト
      if (result === "double_play") {
        // 走者アウトが別途 runner_advances に含まれる場合は考慮しない（2で固定）
      } else {
        outsAdded += runnerOuts;
      }
    }
  }

  return outsAdded;
}

/** 次の打者インデックスを計算する */
function nextBatterIndex(state: LiveGameState): number {
  const active = getActiveLineup(state);
  if (active.length === 0) return 0;
  return (state.currentBatterIndex + 1) % active.length;
}

/**
 * 打席結果を記録し、新しい状態と DB 保存用 PlayByPlay を返す
 */
export function recordAtBatResult(
  state: LiveGameState,
  result: PlayResult,
  detail: PlayDetail = {}
): { newState: LiveGameState; play: Omit<PlayByPlay, "id" | "created_at"> } {
  const batter = getCurrentBatter(state);
  const batterId = batter?.player_id ?? "";
  const battingOrder = batter?.batting_order ?? 0;

  // 走者状況の計算
  let finalRunners: RunnerState;
  let scored: number;

  if (detail.runner_advances && detail.runner_advances.length > 0) {
    const applied = applyRunnerAdvances(state.runners, detail.runner_advances);
    finalRunners = applied.newRunners;
    scored = applied.scored;
  } else {
    const calc = calcDefaultAdvances(result, state.runners, batterId);
    finalRunners = calc.newRunners;
    scored = calc.scored;
  }

  // アウト数の計算
  const advances = detail.runner_advances ?? [];
  const outsAdded = calcOutsAdded(result, advances);
  const newOuts = state.outs + outsAdded;

  // 打点の計算
  const rbis =
    detail.rbis !== undefined
      ? detail.rbis
      : (detail.runner_advances ?? []).filter((a) => a.toBase === 4).length ||
        scored;

  // この打席の投球数（記録済みの投球 + 打席結果となった最後の1球）。
  // 自チームの攻撃中は相手投手の投球なので、自チーム投手の投球数（pitchCountInGame）には加えない
  const pitchCount = detail.pitch_count ?? state.pitchesThisAtBat + 1;

  // スコア
  const newScoreTeam = state.scoreTeam + rbis;

  // PlayByPlay オブジェクト（DB保存用）
  const play: Omit<PlayByPlay, "id" | "created_at"> = {
    game_id: state.gameId,
    team_id: state.teamId,
    inning: state.currentInning,
    inning_half: state.currentHalf,
    play_number: state.playNumber,
    batter_id: batterId,
    pitcher_id: state.currentPitcherId,
    batting_order: battingOrder,
    play_result: result,
    balls_before: state.balls,
    strikes_before: state.strikes,
    outs_before: state.outs,
    runners_before: { ...state.runners },
    runners_after: finalRunners,
    outs_after: newOuts,
    score_team_after: newScoreTeam,
    score_opponent_after: state.scoreOpponent,
    rbis,
    pitch_count: pitchCount,
    fielding_sequence: detail.fielding_sequence,
    error_by: detail.error_by,
  };

  // 次の打者インデックスに進める
  const newBatterIndex = nextBatterIndex(state);

  const newState: LiveGameState = {
    ...state,
    outs: newOuts,
    balls: 0,
    strikes: 0,
    runners: finalRunners,
    scoreTeam: newScoreTeam,
    pitchesThisAtBat: 0,
    // 自チームの打席の投球は相手投手の投球数に加える
    opponentPitchCount: state.opponentPitchCount + pitchCount,
    playNumber: state.playNumber + 1,
    currentBatterIndex: newBatterIndex,
  };

  return { newState, play };
}

// ============================================================
// recordOpponentAtBat
// ============================================================

/**
 * 相手打席の結果を記録し、新しい状態と DB 保存用 PlayByPlay を返す（自チーム守備時の簡易記録）
 *
 * - 相手選手は登録されていないため batter_id には自チーム投手を入れ、is_opponent_play で区別する
 * - 相手の走者は追跡しない（走者状況は空のまま）。相手の得点は「+1点」操作で別途記録する
 * - extraPitches: 打席結果となった最後の1球が投球ボタンで記録されていない場合は 1
 *   （結果ボタンを直接押した場合）。4ボール・3ストライクから自動確定する場合は 0
 * - detail.fielding_sequence: 自チーム野手の守備経過（"6-3" など）。守備成績（刺殺・補殺）は
 *   守備時のプレーからのみ集計するため、ここで残す。三振は捕手（2）の刺殺として自動記録する
 */
export function recordOpponentAtBat(
  state: LiveGameState,
  result: PlayResult,
  extraPitches: 0 | 1,
  detail: { fielding_sequence?: string } = {}
): { newState: LiveGameState; play: Omit<PlayByPlay, "id" | "created_at"> } {
  const outsAdded = calcOutsAdded(result, []);
  const newOuts = state.outs + outsAdded;
  const pitchCount = state.pitchesThisAtBat + extraPitches;
  const isStrikeout = result === "strikeout_swinging" || result === "strikeout_looking";
  const fieldingSequence = detail.fielding_sequence || (isStrikeout ? "2" : undefined);

  const play: Omit<PlayByPlay, "id" | "created_at"> = {
    game_id: state.gameId,
    team_id: state.teamId,
    inning: state.currentInning,
    inning_half: state.currentHalf,
    play_number: state.playNumber,
    batter_id: state.currentPitcherId,
    pitcher_id: state.currentPitcherId,
    batting_order: 0,
    play_result: result,
    fielding_sequence: fieldingSequence,
    balls_before: state.balls,
    strikes_before: state.strikes,
    outs_before: state.outs,
    runners_before: { ...EMPTY_RUNNERS },
    runners_after: { ...EMPTY_RUNNERS },
    outs_after: newOuts,
    score_team_after: state.scoreTeam,
    score_opponent_after: state.scoreOpponent,
    rbis: 0,
    pitch_count: pitchCount,
    is_opponent_play: true,
  };

  const newState: LiveGameState = {
    ...state,
    outs: newOuts,
    balls: 0,
    strikes: 0,
    runners: { ...EMPTY_RUNNERS },
    pitchCountInGame: state.pitchCountInGame + pitchCount,
    pitchesThisAtBat: 0,
    playNumber: state.playNumber + 1,
  };

  return { newState, play };
}

// ============================================================
// recordStolenBase
// ============================================================

/**
 * 盗塁を記録する（走者1人分）
 * 進塁先に別の走者が残っている場合は上書きせず動かさない
 * （2塁・3塁の走者のうち2塁走者だけが盗塁したケースで3塁走者が消えるのを防ぐ。
 *   複数走者の同時盗塁は recordStolenBases が3塁側から順に適用する）
 */
export function recordStolenBase(
  state: LiveGameState,
  runnerId: string,
  success: boolean
): LiveGameState {
  const runners = { ...state.runners };
  let outs = state.outs;

  if (success) {
    // 走者を1塁進める
    if (runners.third === runnerId) {
      // 3塁走者が本盗（ホームスチール）
      runners.third = null;
    } else if (runners.second === runnerId) {
      if (runners.third !== null) return state;
      runners.second = null;
      runners.third = runnerId;
    } else if (runners.first === runnerId) {
      if (runners.second !== null) return state;
      runners.first = null;
      runners.second = runnerId;
    }
  } else {
    // 盗塁死：走者を除去、アウト +1
    if (runners.first === runnerId) runners.first = null;
    if (runners.second === runnerId) runners.second = null;
    if (runners.third === runnerId) runners.third = null;
    outs = outs + 1;
  }

  return { ...state, runners, outs };
}

/** 盗塁モーダルでの走者ごとの選択 */
export interface StolenBaseSelection {
  runnerId: string;
  result: "stolen" | "caught";
}

/**
 * 選択した走者の盗塁・盗塁死をまとめて記録し、新しい状態と DB 保存用のプレー（走者ごと）を返す
 *
 * - 3塁 → 2塁 → 1塁の順に適用し、先頭走者が空けた塁へ後続が進めるようにする（ダブルスチール対応）
 * - 走者の得点（本盗）は走者の得点として自チームスコアに加える（打点は付かない）
 * - プレーの batter_id には盗塁した走者を入れる（成績集計で走者に盗塁を付けるため）。
 *   打席は継続中なので打者・打順は進めない
 */
export function recordStolenBases(
  state: LiveGameState,
  selections: StolenBaseSelection[]
): { newState: LiveGameState; plays: Array<Omit<PlayByPlay, "id" | "created_at">> } {
  const baseOf = (runners: RunnerState, runnerId: string): 1 | 2 | 3 | null =>
    runners.third === runnerId
      ? 3
      : runners.second === runnerId
        ? 2
        : runners.first === runnerId
          ? 1
          : null;

  const ordered = [...selections]
    .map((sel) => ({ ...sel, base: baseOf(state.runners, sel.runnerId) }))
    .filter((sel): sel is StolenBaseSelection & { base: 1 | 2 | 3 } => sel.base !== null)
    .sort((a, b) => b.base - a.base);

  const plays: Array<Omit<PlayByPlay, "id" | "created_at">> = [];
  let current = state;
  for (const sel of ordered) {
    const success = sel.result === "stolen";
    const moved = recordStolenBase(current, sel.runnerId, success);
    if (moved === current) continue; // 進塁先が塞がっていて動けなかった

    // 本盗（3塁走者の盗塁成功）は得点
    const scored = success && sel.base === 3 ? 1 : 0;
    const next: LiveGameState = {
      ...moved,
      scoreTeam: moved.scoreTeam + scored,
      playNumber: current.playNumber + 1,
    };

    const runnerEntry = current.currentBattingOrder.find((e) => e.player_id === sel.runnerId);
    plays.push({
      game_id: current.gameId,
      team_id: current.teamId,
      inning: current.currentInning,
      inning_half: current.currentHalf,
      play_number: current.playNumber,
      batter_id: sel.runnerId,
      pitcher_id: current.currentPitcherId,
      batting_order: runnerEntry?.batting_order ?? 0,
      play_result: success ? "stolen_base" : "caught_stealing",
      balls_before: current.balls,
      strikes_before: current.strikes,
      outs_before: current.outs,
      runners_before: { ...current.runners },
      runners_after: { ...next.runners },
      outs_after: next.outs,
      score_team_after: next.scoreTeam,
      score_opponent_after: next.scoreOpponent,
      rbis: 0,
      pitch_count: 0,
    });
    current = next;
  }

  return { newState: current, plays };
}

// ============================================================
// recordPitchAdvances（暴投・捕逸による進塁）/ recordPickoffErrorAdvances（牽制悪送球による進塁）
// ============================================================

/** 投球による進塁の種類（暴投 / 捕逸） */
export type PitchAdvanceKind = "wild_pitch" | "passed_ball";

/** 走者ごとに進塁先を選んで記録する進塁の種類（暴投 / 捕逸 / 牽制悪送球） */
export type RunnerAdvanceKind = PitchAdvanceKind | "pickoff_error";

/** 暴投・捕逸・牽制悪送球による進塁の進塁先（2・3 は塁、4 は本塁＝生還） */
export type PitchAdvanceTargetBase = 2 | 3 | 4;

/** 暴投・捕逸・牽制悪送球モーダルでの走者ごとの進塁先（そのままの走者は含めない） */
export interface PitchAdvanceSelection {
  runnerId: string;
  toBase: PitchAdvanceTargetBase;
}

/** 塁にいる走者を先の塁から順に返す（3塁 → 2塁 → 1塁） */
function runnersLeadFirst(runners: RunnerState): Array<{ base: 1 | 2 | 3; runnerId: string }> {
  const list: Array<{ base: 1 | 2 | 3; runnerId: string | null }> = [
    { base: 3, runnerId: runners.third },
    { base: 2, runnerId: runners.second },
    { base: 1, runnerId: runners.first },
  ];
  return list.filter((r): r is { base: 1 | 2 | 3; runnerId: string } => r.runnerId !== null);
}

/**
 * 暴投・捕逸・牽制悪送球による進塁先の組み合わせが成り立つかを判定する
 *
 * targets: 走者 ID → 進塁先の塁（1〜3、4 は本塁）。含まれない走者はそのまま。
 * - 戻る（現在の塁より手前）は不可
 * - 塁上で他の走者と重なる・前の走者を追い越すのは不可（本塁に生還した走者の後ろは本塁まで進める）
 * - 塁上にいない走者の指定は不可
 */
export function isValidPitchAdvance(
  runners: RunnerState,
  targets: Readonly<Record<string, number>>
): boolean {
  const onBase = runnersLeadFirst(runners);
  const onBaseIds = new Set(onBase.map((r) => r.runnerId));
  if (Object.keys(targets).some((id) => !onBaseIds.has(id))) return false;

  // 前の走者の到達先（本塁に生還していれば 4、前に走者がいなければ制約なし）
  let aheadFinal: number | null = null;
  for (const r of onBase) {
    const target = targets[r.runnerId] ?? r.base;
    if (!Number.isInteger(target) || target < r.base || target > 4) return false;
    if (aheadFinal !== null && aheadFinal !== 4 && target >= aheadFinal) return false;
    aheadFinal = target;
  }
  return true;
}

/** 走者ごとの進塁の記録結果（steps[i].stateAfter は i 番目のプレーまで適用した状態） */
export interface RunnerAdvanceRecord {
  newState: LiveGameState;
  steps: Array<{ play: Omit<PlayByPlay, "id" | "created_at">; stateAfter: LiveGameState }>;
}

/**
 * 暴投・捕逸による進塁をまとめて記録し、新しい状態と DB 保存用のプレー（走者ごと）を返す
 *
 * - 自チームの攻撃中のみ（守備時は相手の走者を追跡していないため対象外。recordOpponentRunnerPlay を使う）
 * - kind: wild_pitch（暴投）/ passed_ball（捕逸）。プレーの play_result になる
 * - 先の塁の走者から順に（3塁 → 2塁 → 1塁）1人ずつ適用し、各プレーは直前の走者を適用した後の状態から作る
 *   （runners_before / runners_after・得点・play_number が走者ごとに連続する）
 * - プレーの batter_id には進塁した走者を入れる（盗塁と同じ）。打席は継続中なので打者・打順・カウントは変えない
 * - 本塁に生還した走者は自チームの得点 +1（打点は付かない）。盗塁にも数えない
 * - steps[i].stateAfter は i 番目のプレーまで適用した状態（途中で保存に失敗した場合の巻き戻し先）
 * - 組み合わせが成り立たない（isValidPitchAdvance が false）場合は何も記録しない
 */
export function recordPitchAdvances(
  state: LiveGameState,
  kind: PitchAdvanceKind,
  selections: PitchAdvanceSelection[]
): RunnerAdvanceRecord {
  return recordRunnerAdvances(state, kind, selections);
}

/**
 * 牽制悪送球（牽制の送球の失策）による進塁をまとめて記録する（自チームの攻撃中のみ）
 *
 * - 記録の仕方は recordPitchAdvances と同じ（走者ごとに1行、batter_id は走者、生還は得点 +1・打点なし、アウトは増えない）
 * - fieldingSequence: 相手野手の守備経過（必須。失策した野手に E を付ける。"1E-3"・"1-3E" など）。
 *   各走者の行に同じ守備経過を残す（スコアシートの表示用。自チーム攻撃時なので守備成績には含めない）
 * - 守備経過が失策を含む正しい形式でない（isValidErrorFieldingSequence が false）場合は何も記録しない
 */
export function recordPickoffErrorAdvances(
  state: LiveGameState,
  selections: PitchAdvanceSelection[],
  fieldingSequence: string
): RunnerAdvanceRecord {
  if (!isValidErrorFieldingSequence(fieldingSequence)) return { newState: state, steps: [] };
  return recordRunnerAdvances(state, "pickoff_error", selections, fieldingSequence);
}

/** 暴投・捕逸・牽制悪送球による進塁の共通処理（recordPitchAdvances / recordPickoffErrorAdvances を参照） */
function recordRunnerAdvances(
  state: LiveGameState,
  kind: RunnerAdvanceKind,
  selections: PitchAdvanceSelection[],
  fieldingSequence?: string
): RunnerAdvanceRecord {
  const empty = { newState: state, steps: [] };
  if (!isTeamBatting(state.currentHalf, state.isHome)) return empty;

  const targets: Record<string, number> = {};
  for (const sel of selections) targets[sel.runnerId] = sel.toBase;
  if (!isValidPitchAdvance(state.runners, targets)) return empty;

  const moving = runnersLeadFirst(state.runners).filter(
    (r) => targets[r.runnerId] !== undefined && targets[r.runnerId] > r.base
  );

  const steps: Array<{ play: Omit<PlayByPlay, "id" | "created_at">; stateAfter: LiveGameState }> =
    [];
  let current = state;
  for (const r of moving) {
    const toBase = targets[r.runnerId];
    const runners: RunnerState = { ...current.runners };
    const fromKey = baseToKey(r.base);
    // 先の走者を適用済みの状態から計算する（走者が想定の塁にいなければ以降は記録しない）
    if (runners[fromKey] !== r.runnerId) break;
    runners[fromKey] = null;
    if (toBase < 4) {
      const toKey = baseToKey(toBase as 1 | 2 | 3);
      if (runners[toKey] !== null) break; // 進塁先が塞がっている（検証済みのため通常は起きない）
      runners[toKey] = r.runnerId;
    }
    const scored = toBase === 4 ? 1 : 0;
    const next: LiveGameState = {
      ...current,
      runners,
      scoreTeam: current.scoreTeam + scored,
      playNumber: current.playNumber + 1,
    };

    const runnerEntry = current.currentBattingOrder.find((e) => e.player_id === r.runnerId);
    steps.push({
      play: {
        game_id: current.gameId,
        team_id: current.teamId,
        inning: current.currentInning,
        inning_half: current.currentHalf,
        play_number: current.playNumber,
        batter_id: r.runnerId,
        pitcher_id: current.currentPitcherId,
        batting_order: runnerEntry?.batting_order ?? 0,
        play_result: kind,
        balls_before: current.balls,
        strikes_before: current.strikes,
        outs_before: current.outs,
        runners_before: { ...current.runners },
        runners_after: { ...next.runners },
        outs_after: next.outs,
        score_team_after: next.scoreTeam,
        score_opponent_after: next.scoreOpponent,
        rbis: 0,
        pitch_count: 0,
        ...(fieldingSequence ? { fielding_sequence: fieldingSequence } : {}),
      },
      stateAfter: next,
    });
    current = next;
  }

  return { newState: current, steps };
}

// ============================================================
// recordPickoff（牽制死）
// ============================================================

/**
 * 自チームの走者の牽制死を記録する（自チームの攻撃中のみ）
 *
 * - 走者を塁から除き、アウト +1。得点・打点は動かない
 * - プレーの batter_id には走者を入れる（盗塁死と同じ）。打席は継続中なので打者・打順・カウントは変えない
 * - fieldingSequence: 相手野手の守備経過（"1-3" など。任意）。スコアシートの表示に使い、守備成績には含めない
 *   （自チーム攻撃時の守備経過は相手野手の守備番号のため）
 * - 守備時・走者が塁にいない場合は null（何も記録しない）
 */
export function recordPickoff(
  state: LiveGameState,
  runnerId: string,
  fieldingSequence?: string
): { newState: LiveGameState; play: Omit<PlayByPlay, "id" | "created_at"> } | null {
  if (!isTeamBatting(state.currentHalf, state.isHome)) return null;
  const onBase = runnersLeadFirst(state.runners).find((r) => r.runnerId === runnerId);
  if (!onBase) return null;

  const runners: RunnerState = { ...state.runners, [baseToKey(onBase.base)]: null };
  const newOuts = state.outs + 1;
  const runnerEntry = state.currentBattingOrder.find((e) => e.player_id === runnerId);
  const play: Omit<PlayByPlay, "id" | "created_at"> = {
    game_id: state.gameId,
    team_id: state.teamId,
    inning: state.currentInning,
    inning_half: state.currentHalf,
    play_number: state.playNumber,
    batter_id: runnerId,
    pitcher_id: state.currentPitcherId,
    batting_order: runnerEntry?.batting_order ?? 0,
    play_result: "picked_off",
    balls_before: state.balls,
    strikes_before: state.strikes,
    outs_before: state.outs,
    runners_before: { ...state.runners },
    runners_after: { ...runners },
    outs_after: newOuts,
    score_team_after: state.scoreTeam,
    score_opponent_after: state.scoreOpponent,
    rbis: 0,
    pitch_count: 0,
    fielding_sequence: fieldingSequence || undefined,
  };
  const newState: LiveGameState = {
    ...state,
    runners,
    outs: newOuts,
    playNumber: state.playNumber + 1,
  };
  return { newState, play };
}

/** 守備時に簡易記録する相手走者のプレー */
export type OpponentRunnerPlayResult = Extract<
  PlayResult,
  "stolen_base" | "caught_stealing" | "wild_pitch" | "passed_ball" | "picked_off" | "pickoff_error"
>;

/** 守備経過を残す相手走者のプレー（牽制死・牽制悪送球）か */
export function isOpponentRunnerPlayWithFielding(result: OpponentRunnerPlayResult): boolean {
  return result === "picked_off" || result === "pickoff_error";
}

/**
 * 相手走者のプレー（盗塁・盗塁阻止・暴投・捕逸・牽制死・牽制悪送球）を記録する（自チーム守備時）
 *
 * 相手の走者は追跡していない（runners は守備時は常に空）ため、走者のいた塁と結果だけを
 * is_opponent_play のプレーとして残す（result_detail に "N塁"）。
 * - 盗塁阻止（caught_stealing）・牽制死（picked_off）はアウト +1 として投手成績のアウト数に含める
 * - 暴投・捕逸・牽制悪送球で生還した相手の得点は「+1点」操作で別途記録する（直前の相手打席＝このプレーに紐づく）
 * - fieldingSequence: 牽制死・牽制悪送球の守備経過。牽制死は任意（"1-3" など。刺殺・補殺に反映）、
 *   牽制悪送球は必須（失策した野手に E。"1E-3"・"1-3E" など。E の付いた野手に失策を付け、刺殺・補殺は付けない。
 *   必須チェックは入力画面で行う）。その他のプレーでは使わない
 * - 打席は継続中なのでカウント・投球数は維持する
 */
export function recordOpponentRunnerPlay(
  state: LiveGameState,
  base: 1 | 2 | 3,
  result: OpponentRunnerPlayResult,
  fieldingSequence?: string
): { newState: LiveGameState; play: Omit<PlayByPlay, "id" | "created_at"> } {
  const isOut = result === "caught_stealing" || result === "picked_off";
  const newOuts = isOut ? state.outs + 1 : state.outs;
  const play: Omit<PlayByPlay, "id" | "created_at"> = {
    game_id: state.gameId,
    team_id: state.teamId,
    inning: state.currentInning,
    inning_half: state.currentHalf,
    play_number: state.playNumber,
    // 相手選手は登録されていないため、他の相手打席と同じく自チーム投手をプレースホルダにする
    batter_id: state.currentPitcherId,
    pitcher_id: state.currentPitcherId,
    batting_order: 0,
    play_result: result,
    balls_before: state.balls,
    strikes_before: state.strikes,
    outs_before: state.outs,
    runners_before: { ...EMPTY_RUNNERS },
    runners_after: { ...EMPTY_RUNNERS },
    outs_after: newOuts,
    score_team_after: state.scoreTeam,
    score_opponent_after: state.scoreOpponent,
    rbis: 0,
    pitch_count: 0,
    ...(isOpponentRunnerPlayWithFielding(result) && fieldingSequence
      ? { fielding_sequence: fieldingSequence }
      : {}),
    notes: `${base}塁`,
    is_opponent_play: true,
  };
  const newState: LiveGameState = {
    ...state,
    outs: newOuts,
    playNumber: state.playNumber + 1,
  };
  return { newState, play };
}

/**
 * 相手走者の盗塁・盗塁死を記録する（自チーム守備時）
 * 盗塁阻止はアウト +1 として投手成績のアウト数に含める（recordOpponentRunnerPlay を参照）
 */
export function recordOpponentStolenBase(
  state: LiveGameState,
  base: 1 | 2 | 3,
  success: boolean
): { newState: LiveGameState; play: Omit<PlayByPlay, "id" | "created_at"> } {
  return recordOpponentRunnerPlay(state, base, success ? "stolen_base" : "caught_stealing");
}

// ============================================================
// 相手投手（自チーム攻撃時）
// ============================================================

/** プレー記録に残す相手投手交代の識別子（result_detail に "名前" を保存） */
export function recordOpponentPitcherChange(
  state: LiveGameState,
  pitcherName: string
): { newState: LiveGameState; play: Omit<PlayByPlay, "id" | "created_at"> } {
  const name = pitcherName.trim();
  const batter = getCurrentBatter(state);
  const play: Omit<PlayByPlay, "id" | "created_at"> = {
    game_id: state.gameId,
    team_id: state.teamId,
    inning: state.currentInning,
    inning_half: state.currentHalf,
    play_number: state.playNumber,
    // 打席途中の特殊プレー。players FK のため打者（いなければ自チーム投手）をプレースホルダに入れる
    batter_id: batter?.player_id ?? state.currentPitcherId,
    pitcher_id: state.currentPitcherId,
    batting_order: batter?.batting_order ?? 0,
    play_result: "opponent_pitcher_change",
    balls_before: state.balls,
    strikes_before: state.strikes,
    outs_before: state.outs,
    runners_before: { ...state.runners },
    runners_after: { ...state.runners },
    outs_after: state.outs,
    score_team_after: state.scoreTeam,
    score_opponent_after: state.scoreOpponent,
    rbis: 0,
    pitch_count: 0,
    notes: name || undefined,
  };
  const newState: LiveGameState = {
    ...state,
    // 識別子は保存後にプレーの id へ差し替える（deriveOpponentPitcher と同じ値になる）
    opponentPitcherId: `pending-${state.playNumber}`,
    opponentPitcherName: name,
    opponentPitchCount: 0,
    playNumber: state.playNumber + 1,
  };
  return { newState, play };
}

/**
 * プレー記録から相手投手の状態（名前・投球数）を復元する（再開・取消後の再計算用）
 * 最後の相手投手交代以降に確定した自チーム打席の pitch_count を投球数とする
 */
export function deriveOpponentPitcher(
  plays: PlayByPlay[]
): Pick<LiveGameState, "opponentPitcherId" | "opponentPitcherName" | "opponentPitchCount"> {
  let id = "";
  let name = "";
  let count = 0;
  for (const play of plays) {
    if (play.play_result === "opponent_pitcher_change") {
      id = play.id ?? `change-${play.play_number}`;
      name = play.notes ?? "";
      count = 0;
      continue;
    }
    if (play.is_opponent_play) continue;
    count += play.pitch_count;
  }
  return { opponentPitcherId: id, opponentPitcherName: name, opponentPitchCount: count };
}

// ============================================================
// recordOpponentRun
// ============================================================

/**
 * 相手チームの得点を増減する（相手の攻撃中の簡易入力用）
 * 現在の半イニング開始時点のスコアを下回らないよう下限を設ける
 */
export function recordOpponentRun(
  state: LiveGameState,
  delta: number
): LiveGameState {
  const base = getHalfStartScores(state).scoreOpponent;
  const scoreOpponent = Math.max(base, state.scoreOpponent + delta);
  return { ...state, scoreOpponent };
}

// ============================================================
// toInningScoreTable
// ============================================================

/**
 * 累積スナップショット（inningScores）から games.inning_scores 用の
 * イニング別得点表を作る。進行中（未確定）の半イニングの得点も含める。
 * 各半イニングの得点は「その半イニング終了時の累積 − 直前の累積」で求めるため、
 * 先攻・後攻（どちらの半イニングを自チームが攻撃するか）に依存しない。
 */
export function toInningScoreTable(state: LiveGameState): InningScore[] {
  const snapshots = [...state.inningScores].sort(
    (a, b) => halfIndex(a.inning, a.half) - halfIndex(b.inning, b.half)
  );
  const hasCurrent = snapshots.some(
    (s) => s.inning === state.currentInning && s.half === state.currentHalf
  );
  const entries: LiveInningScore[] = hasCurrent
    ? snapshots
    : [
        ...snapshots,
        {
          inning: state.currentInning,
          half: state.currentHalf,
          scoreTeam: state.scoreTeam,
          scoreOpponent: state.scoreOpponent,
        },
      ];

  const table = new Map<number, InningScore>();
  let prevTeam = 0;
  let prevOpponent = 0;
  for (const s of entries) {
    const row = table.get(s.inning) ?? {
      inning: s.inning,
      score_team: 0,
      score_opponent: 0,
    };
    row.score_team += Math.max(0, s.scoreTeam - prevTeam);
    row.score_opponent += Math.max(0, s.scoreOpponent - prevOpponent);
    table.set(s.inning, row);
    prevTeam = s.scoreTeam;
    prevOpponent = s.scoreOpponent;
  }

  const maxInning = Math.max(state.currentInning, ...entries.map((e) => e.inning));
  return Array.from({ length: maxInning }, (_, i) => {
    return table.get(i + 1) ?? { inning: i + 1, score_team: 0, score_opponent: 0 };
  });
}

// ============================================================
// recordSubstitution
// ============================================================

/**
 * 出場中の選手同士の守備位置を入れ替える（投手交代で前の投手が野手に回るなど）
 *
 * 打順・出場状態はそのままで守備位置だけ交換する。交換後に投手（P）になった選手がいれば
 * currentPitcherId をその選手にし、投球数は新しい投手の分から数え直す。
 * どちらかが出場中でなければ何もしない。
 */
function swapPositions(
  state: LiveGameState,
  playerAId: string,
  playerBId: string
): LiveGameState {
  if (playerAId === playerBId) return state;
  const a = state.currentBattingOrder.find((e) => e.player_id === playerAId && e.is_active);
  const b = state.currentBattingOrder.find((e) => e.player_id === playerBId && e.is_active);
  if (!a || !b) return state;

  const newBattingOrder = state.currentBattingOrder.map((entry) => {
    if (entry.player_id === playerAId) return { ...entry, position: b.position };
    if (entry.player_id === playerBId) return { ...entry, position: a.position };
    return entry;
  });

  const newPitcher = newBattingOrder.find(
    (e) => (e.player_id === playerAId || e.player_id === playerBId) && e.position === "P"
  );
  const pitcherChanged = newPitcher !== undefined && newPitcher.player_id !== state.currentPitcherId;

  return {
    ...state,
    currentBattingOrder: newBattingOrder,
    currentPitcherId: pitcherChanged ? newPitcher.player_id : state.currentPitcherId,
    pitchCountInGame: pitcherChanged ? 0 : state.pitchCountInGame,
  };
}

/**
 * 出場中の選手1人の守備位置を変える（複数人の守備位置の変更の1行。position-change.ts）
 *
 * 打順・出場状態はそのままで守備位置だけ変える。投手（P）になった選手がいれば
 * currentPitcherId をその選手にし、投球数は新しい投手の分から数え直す。
 * 1回の操作の行（グループ）を順に適用すると、途中では守備位置が重なるが、最後の行まで適用すると
 * 出場中の全選手の守備位置が1人ずつになる（validatePositionChanges で保存前に確かめている）。
 * 選手が出場中でない・新しい守備位置がなければ何もしない。
 */
function changePosition(state: LiveGameState, playerId: string, newPosition: string | undefined): LiveGameState {
  if (!newPosition) return state;
  const target = state.currentBattingOrder.find((e) => e.player_id === playerId && e.is_active);
  if (!target) return state;

  const newBattingOrder = state.currentBattingOrder.map((entry) =>
    entry.player_id === playerId && entry.is_active ? { ...entry, position: newPosition } : entry
  );
  const pitcherChanged = newPosition === "P" && playerId !== state.currentPitcherId;

  return {
    ...state,
    currentBattingOrder: newBattingOrder,
    currentPitcherId: pitcherChanged ? playerId : state.currentPitcherId,
    pitchCountInGame: pitcherChanged ? 0 : state.pitchCountInGame,
  };
}

/**
 * 選手交代を記録する
 */
export function recordSubstitution(
  state: LiveGameState,
  sub: Substitution
): LiveGameState {
  // 出場中の選手同士の守備位置の変更は打順を変えずに守備位置だけ変える。
  // 新形式（1人1行。player_out_id = player_in_id）はその選手を new_position へ、
  // 旧形式（2026-10-06 以前の2人の交換）は2人の守備位置を交換する
  if (sub.substitution_type === "position_swap") {
    return sub.player_out_id === sub.player_in_id
      ? changePosition(state, sub.player_in_id, sub.position)
      : swapPositions(state, sub.player_out_id, sub.player_in_id);
  }

  const newBattingOrder = state.currentBattingOrder.map((entry) => {
    if (entry.player_id === sub.player_out_id) {
      return { ...entry, is_active: false };
    }
    return entry;
  });

  // 退く選手（打順表での位置）。入る選手はこの選手と同じ打順に入る
  const outIndex = state.currentBattingOrder.findIndex(
    (e) => e.player_id === sub.player_out_id
  );
  const outEntry = outIndex >= 0 ? state.currentBattingOrder[outIndex] : undefined;

  const newEntry: LineupEntry = {
    player_id: sub.player_in_id,
    player_name: "", // UIが設定する
    player_number: 0,
    position: sub.position ?? outEntry?.position ?? "",
    batting_order: outEntry?.batting_order ?? sub.batting_order ?? 0,
    is_active: true,
  };

  // 交代選手のエントリを探す（既に打順表にいる場合（再出場）はその位置でアクティブ化。
  // いなければ退いた選手の直後に入れる）。
  // 出場中の並びの順番が打順になるため（getCurrentBatter は並びのインデックスで引く）、末尾に追加すると
  // 代打がその打席に入らず、以降の打順もずれる。退いた選手の直後なら、退いた選手が占めていた並びの位置に入る
  const existingIndex = newBattingOrder.findIndex(
    (e) => e.player_id === sub.player_in_id
  );
  if (existingIndex >= 0) {
    newBattingOrder[existingIndex] = {
      ...newBattingOrder[existingIndex],
      is_active: true,
    };
  } else if (outIndex >= 0) {
    newBattingOrder.splice(outIndex + 1, 0, newEntry);
  } else {
    // 退く選手が打順表にいない（打順に入っていない投手の交代など）
    newBattingOrder.push(newEntry);
  }

  // 投手交代の場合は currentPitcherId を更新し、投球数は新しい投手の分から数え直す
  // （エンジンはプレー記録を持たないため 0 に戻す。再登板の球数は呼び出し側が
  //   calcPitchCountForPitcher で保存済みのプレー記録から補正する）
  const isPitcherChange =
    sub.substitution_type === "pitcher" && sub.player_in_id !== state.currentPitcherId;
  const newPitcherId = isPitcherChange ? sub.player_in_id : state.currentPitcherId;

  return {
    ...state,
    currentBattingOrder: newBattingOrder,
    currentPitcherId: newPitcherId,
    pitchCountInGame: isPitcherChange ? 0 : state.pitchCountInGame,
  };
}

// ============================================================
// タイブレーク
// ============================================================

/** タイブレーク設定の表示ラベル */
export const TIEBREAK_MODE_LABEL: Record<TiebreakMode, string> = {
  first_second: "1・2塁",
  first: "1塁",
};

/** 値が games.tiebreak_mode として正しければそのまま、それ以外（null・未知の値）は null */
export function toTiebreakMode(value: unknown): TiebreakMode | null {
  return value === "first" || value === "first_second" ? value : null;
}

/**
 * 指定した半イニングがタイブレークの走者を置く半イニングか
 * （延長回〔規定イニングより後〕の自チームの攻撃で、タイブレーク設定がある）。
 * 相手の攻撃は走者を追跡していないため対象外（相手の得点は「+1点」で記録する）
 */
export function isTiebreakHalf(
  state: Pick<LiveGameState, "totalInnings" | "isHome" | "tiebreakMode">,
  inning: number,
  half: InningHalf
): boolean {
  return (
    state.tiebreakMode !== null &&
    inning > state.totalInnings &&
    isTeamBatting(half, state.isHome)
  );
}

/**
 * タイブレークで置く走者（半イニングの先頭打者〔currentBatterIndex〕の打順の前の打者）
 *
 * 出場中の打順（選手交代・代走を反映した currentBattingOrder の is_active）で数え、打順は一巡して巡回する。
 * - first_second: 1塁 = 1つ前の打者、2塁 = 2つ前の打者
 * - first: 1塁 = 1つ前の打者
 * 出場中の選手がいなければ走者なし。出場中が1人だけのときは同じ選手を2つの塁に置かない（1塁だけ）
 */
export function getTiebreakRunners(
  state: Pick<LiveGameState, "currentBattingOrder" | "currentBatterIndex">,
  mode: TiebreakMode
): RunnerState {
  const active = state.currentBattingOrder.filter((e) => e.is_active);
  const n = active.length;
  if (n === 0) return { ...EMPTY_RUNNERS };
  const leadoff = ((state.currentBatterIndex % n) + n) % n;
  const before = (k: number) => active[(((leadoff - k) % n) + n) % n].player_id;
  return {
    first: before(1),
    second: mode === "first_second" && n >= 2 ? before(2) : null,
    third: null,
  };
}

/**
 * 規定イニングの最終回裏が3アウトで終わり同点で、延長か引き分けかを選ぶ必要があるか
 *
 * 判定は規定イニングの最終回だけ（延長回が同点で終わってもそのまま次の回へ進む。延長回を同点のまま
 * 終える場合はメニューの「試合終了」で確定する）。最終回表の終了時点で同点なら裏へ進むため false
 */
export function needsExtraInningDecision(state: LiveGameState): boolean {
  return (
    state.outs >= 3 &&
    state.currentInning === state.totalInnings &&
    state.currentHalf === "bottom" &&
    state.scoreTeam === state.scoreOpponent
  );
}

// ============================================================
// advanceInning
// ============================================================

/**
 * イニングを進める
 * 次の半イニングが延長回の自チームの攻撃で、タイブレーク設定があれば、走者を置いた状態から始める
 */
export function advanceInning(state: LiveGameState): LiveGameState {
  // 現在のイニングスコアを記録
  const existingScore = state.inningScores.find(
    (s) => s.inning === state.currentInning && s.half === state.currentHalf
  );

  const newInningScores: LiveInningScore[] = existingScore
    ? state.inningScores
    : [
        ...state.inningScores,
        {
          inning: state.currentInning,
          half: state.currentHalf,
          scoreTeam: state.scoreTeam,
          scoreOpponent: state.scoreOpponent,
        },
      ];

  // 次のイニング・表裏を計算
  const next = nextHalf(state.currentInning, state.currentHalf);
  // タイブレークの走者（打順は維持するので、現在の currentBatterIndex が次の半イニングの先頭打者）
  const runners =
    state.tiebreakMode !== null && isTiebreakHalf(state, next.inning, next.half)
      ? getTiebreakRunners(state, state.tiebreakMode)
      : { ...EMPTY_RUNNERS };

  return {
    ...state,
    currentInning: next.inning,
    currentHalf: next.half,
    outs: 0,
    balls: 0,
    strikes: 0,
    pitchesThisAtBat: 0,
    runners,
    inningScores: newInningScores,
    // currentBatterIndex は維持（続きの打順から）
  };
}

// ============================================================
// isGameOver
// ============================================================

/**
 * 試合終了かどうかを判定する
 * （現在の半イニングが3アウトで終了した時点の状態を渡す。相手の攻撃終了時は outs=3 にして呼ぶ）
 */
export function isGameOver(state: LiveGameState): boolean {
  const { currentInning, currentHalf, totalInnings, outs, scoreTeam, scoreOpponent, isHome } = state;

  // 3アウトでない場合は終了しない
  if (outs < 3) return false;

  // 規定イニングに達していない場合は終了しない
  if (currentInning < totalInnings) return false;

  // 規定イニング以降（延長含む）：同点なら継続
  if (scoreTeam === scoreOpponent) return false;

  // 裏が終了して同点でなければ終了
  if (currentHalf === "bottom") return true;

  // 表が終了した時点で後攻チームがリードしていれば裏は行わず終了
  // 後攻チームは isHome=true なら自チーム、false なら相手チーム
  const homeTeamLeads = isHome
    ? scoreTeam > scoreOpponent
    : scoreOpponent > scoreTeam;
  return homeTeamLeads;
}

// ============================================================
// undoLastPlay
// ============================================================

/**
 * 最後のプレーを取り消す
 */
export function undoLastPlay(
  state: LiveGameState,
  lastPlay: PlayByPlay
): LiveGameState {
  const active = getActiveLineup(state);

  // 取り消すプレーの打者に戻す（走者のプレー〔盗塁・盗塁死・牽制死・暴投・捕逸・牽制悪送球〕・相手投手交代は打席継続中なので打者は変わらない。
  // 相手打席の取り消しでは自チームの打順は動かない）
  const atBatContinues = isAtBatContinuing(lastPlay.play_result);
  let prevBatterIndex = state.currentBatterIndex;
  if (!atBatContinues && !lastPlay.is_opponent_play && active.length > 0) {
    // 打者がその後に交代で退いていれば、同じ打順に入った選手に戻す
    const batterIndex = findActiveIndexOfSlot(state.currentBattingOrder, lastPlay.batter_id);
    prevBatterIndex =
      batterIndex >= 0
        ? batterIndex
        : (state.currentBatterIndex - 1 + active.length) % active.length;
  }

  // プレーが記録された半イニングに戻す（3アウト目を取り消すと攻守交代後からでも戻れる）。
  // その半イニング以降のスナップショットは未確定に戻るため破棄する
  const playHalfIndex = halfIndex(lastPlay.inning, lastPlay.inning_half);
  const inningScores = state.inningScores.filter(
    (s) => halfIndex(s.inning, s.half) < playHalfIndex
  );

  // 自チームの得点のうち取り消す分
  // - 相手打席（is_opponent_play）では自チームの得点は動かない。rbis は相手の得点なので使わない
  // - 走者のプレー（本盗・暴投・捕逸・牽制悪送球による生還）の得点は打点（rbis = 0）ではないため、走者の生還から求める
  //   （盗塁死・牽制死は得点しない）
  // - 打席結果は打点（rbis。recordAtBatResult も打点分を得点に加えている）
  const runsToUndo = lastPlay.is_opponent_play
    ? 0
    : isRunnerPlayResult(lastPlay.play_result)
      ? isRunnerScoredOnPlay(lastPlay)
        ? 1
        : 0
      : lastPlay.rbis;

  // 相手打席の rbis には「+1点」操作で紐づけた相手の得点が入っているため、取り消しで一緒に戻す。
  // 自チームの打席では score_opponent_after がその時点の相手スコア（相手の得点は含まれない）
  const scoreOpponent = lastPlay.is_opponent_play
    ? lastPlay.score_opponent_after - lastPlay.rbis
    : lastPlay.score_opponent_after;

  return {
    ...state,
    currentInning: lastPlay.inning,
    currentHalf: lastPlay.inning_half,
    runners: { ...lastPlay.runners_before },
    outs: lastPlay.outs_before,
    balls: lastPlay.balls_before,
    strikes: lastPlay.strikes_before,
    scoreTeam: lastPlay.score_team_after - runsToUndo,
    scoreOpponent,
    inningScores,
    currentBatterIndex: prevBatterIndex,
    // 相手打席の投球数は自チーム投手の投球数から差し引く
    pitchCountInGame: lastPlay.is_opponent_play
      ? Math.max(0, state.pitchCountInGame - lastPlay.pitch_count)
      : state.pitchCountInGame,
    // 自チーム打席の投球数は相手投手の投球数から差し引く
    // （相手投手交代の取り消しは前の投手に戻す必要があるため、呼び出し側が deriveOpponentPitcher で再計算する）
    opponentPitchCount: lastPlay.is_opponent_play
      ? state.opponentPitchCount
      : Math.max(0, state.opponentPitchCount - lastPlay.pitch_count),
    // 打席継続中のプレー（走者のプレー・相手投手交代）の取り消しでは同じ打席に戻るため、記録中の投球数を維持する。
    // 打席結果の取り消しでは、結果となった最後の1球を除いた投球数（pitch_count - 1）に戻す
    pitchesThisAtBat: atBatContinues
      ? state.pitchesThisAtBat
      : Math.max(0, lastPlay.pitch_count - 1),
    playNumber: Math.max(1, state.playNumber - 1),
  };
}

// ============================================================
// calcPitchCountForPitcher
// ============================================================

/**
 * 自チーム投手の投球数を求める
 *
 * 守備時に記録した相手打席（is_opponent_play）のうち、指定した投手が投げたものだけを合計する。
 * 投手交代後に前任投手の球数を含めないため、試合全体ではなく投手ごとに数える。
 */
export function calcPitchCountForPitcher(plays: PlayByPlay[], pitcherId: string): number {
  if (!pitcherId) return 0;
  return plays
    .filter((p) => p.is_opponent_play && p.pitcher_id === pitcherId)
    .reduce((sum, p) => sum + (p.pitch_count ?? 0), 0);
}

// ============================================================
// rebuildStateFromPlays
// ============================================================

/**
 * rebuildStateFromPlays が参照する games の列
 * （試合詳細（Game）に加え、ホーム画面の進行中試合の要約（LiveGameSummary）からも復元できるよう最小限にする）
 */
export type LiveGameSource = Pick<
  Game,
  | "id"
  | "team_id"
  | "total_innings"
  | "is_home"
  | "inning_scores"
  | "live_inning"
  | "live_half"
  | "live_balls"
  | "live_strikes"
  | "tiebreak_mode"
>;

/**
 * games.live_balls / live_strikes（進行中の打席のカウント）を復元する
 *
 * 保存時の現在位置（live_inning / live_half）がプレー記録から復元した現在位置と一致する場合のみ使い、
 * 一致しない（攻守交代の保存に失敗した・古い値が残っている）場合は 0 にする。
 * 値は表示上の上限（3ボール・2ストライク）に収める
 */
export function restoreLiveCount(
  game: Pick<LiveGameSource, "live_inning" | "live_half" | "live_balls" | "live_strikes">,
  position: { inning: number; half: InningHalf }
): { balls: number; strikes: number } {
  if (game.live_inning !== position.inning || game.live_half !== position.half) {
    return { balls: 0, strikes: 0 };
  }
  const clamp = (value: number | null | undefined, max: number) =>
    typeof value === "number" && Number.isFinite(value)
      ? Math.min(max, Math.max(0, Math.trunc(value)))
      : 0;
  return { balls: clamp(game.live_balls, 3), strikes: clamp(game.live_strikes, 2) };
}

/**
 * 既存のプレーリストから状態を再構築する（試合再開用）
 */
export function rebuildStateFromPlays(
  game: LiveGameSource,
  lineups: GameLineup[],
  plays: PlayByPlay[],
  subs: Substitution[]
): LiveGameState {
  // ラインナップを LineupEntry 形式に変換
  const lineupEntries: LineupEntry[] = lineups.map((l) => ({
    player_id: l.player_id,
    player_name: l.players?.name ?? l.player?.name ?? "",
    // この試合の背番号（game_lineups.game_number）があればそちらを使う
    player_number: l.game_number ?? l.players?.number ?? l.player?.number ?? 0,
    position: l.position ?? l.players?.position ?? "",
    batting_order: l.batting_order ?? 0,
    is_active: l.is_starter,
  }));

  const totalInnings = game.total_innings ?? 7;
  const isHome = game.is_home ?? false;

  // 初期状態を構築
  let state = createInitialState(
    game.id,
    game.team_id,
    lineupEntries,
    totalInnings,
    isHome
  );

  state = { ...state, tiebreakMode: toTiebreakMode(game.tiebreak_mode) };

  // 選手交代を時系列に適用
  for (const sub of subs) {
    state = recordSubstitution(state, sub);
  }

  // 交代で入った選手（エンジンは名前・背番号を持たない）は、ラインナップ（控えを含む）から補う
  const lineupEntryById = new Map(lineupEntries.map((e) => [e.player_id, e]));
  state = {
    ...state,
    currentBattingOrder: state.currentBattingOrder.map((e) => {
      if (e.player_name) return e;
      const registered = lineupEntryById.get(e.player_id);
      return registered
        ? { ...e, player_name: registered.player_name, player_number: registered.player_number }
        : e;
    }),
  };

  // 相手チームのイニング別得点は games.inning_scores を正とする
  // （相手の攻撃はプレー記録に含まれず、ライブ入力中に games 行へ都度保存しているため）
  const opponentRunsByInning = new Map<number, number>();
  for (const s of game.inning_scores ?? []) {
    opponentRunsByInning.set(s.inning, s.score_opponent);
  }
  const opponentTotalFromTable = Array.from(opponentRunsByInning.values()).reduce(
    (sum, runs) => sum + runs,
    0
  );

  const lastPlay = plays.length > 0 ? plays[plays.length - 1] : null;

  // 現在位置: 最後のプレーの半イニング。3アウトで終わっていれば次の半イニングへ進める
  // （UI 側の advanceInning は React の状態にしか反映されないため、ここで再適用する）。
  // 3アウトが試合終了条件を満たしている場合は進めず、3アウトのまま復元する
  // （終了処理が失敗した試合をメニューの「試合終了」で確定し直せるようにする）。
  // 規定最終回裏の3アウト・同点（延長か引き分けかの選択待ち）も進めず3アウトのまま復元する
  // （延長を選んだ後なら live_inning / live_half が先へ進んでいるため、下の処理でその位置から再開する）
  let position: { inning: number; half: InningHalf } = lastPlay
    ? { inning: lastPlay.inning, half: lastPlay.inning_half }
    : { inning: 1, half: "top" };
  let outs = lastPlay?.outs_after ?? 0;
  let runners: RunnerState = lastPlay ? { ...lastPlay.runners_after } : { ...EMPTY_RUNNERS };
  if (lastPlay && outs >= 3) {
    const endedState: LiveGameState = {
      ...state,
      currentInning: position.inning,
      currentHalf: position.half,
      outs,
      scoreTeam: lastPlay.score_team_after,
      scoreOpponent: lastPlay.score_opponent_after,
    };
    if (!isGameOver(endedState) && !needsExtraInningDecision(endedState)) {
      position = nextHalf(position.inning, position.half);
      outs = 0;
      runners = { ...EMPTY_RUNNERS };
    }
  }

  // ライブ入力中に都度保存している現在位置（games.live_inning / live_half）が
  // プレー記録から求めた位置より進んでいれば、そちらを採用する。
  // 相手の攻撃の終了（攻守交代）はプレー記録に残らないため、攻守交代直後の再開ではこれが唯一の復元元。
  // 保存されていない・遅れている場合はプレー記録側の位置にフォールバックする
  if (game.live_inning && game.live_half) {
    const persistedIndex = halfIndex(game.live_inning, game.live_half);
    if (persistedIndex > halfIndex(position.inning, position.half)) {
      position = { inning: game.live_inning, half: game.live_half };
      outs = 0;
      runners = { ...EMPTY_RUNNERS };
    }
  }

  // 自チームの半イニングごとの累積得点（プレー記録の最後の値）
  const teamScoreByHalf = new Map<number, number>();
  for (const play of plays) {
    teamScoreByHalf.set(halfIndex(play.inning, play.inning_half), play.score_team_after);
  }

  // 現在位置より前の半イニングのスナップショットを時系列で再構築
  const inningScores: LiveInningScore[] = [];
  let teamCum = 0;
  let opponentCum = 0;
  const currentIndex = halfIndex(position.inning, position.half);
  for (let idx = 0; idx < currentIndex; idx++) {
    const { inning, half } = halfFromIndex(idx);
    if (isTeamBatting(half, isHome)) {
      teamCum = teamScoreByHalf.get(idx) ?? teamCum;
    } else {
      opponentCum += opponentRunsByInning.get(inning) ?? 0;
    }
    inningScores.push({ inning, half, scoreTeam: teamCum, scoreOpponent: opponentCum });
  }

  // 現在のスコア（自チームはプレー記録、相手は得点表を優先し、プレー記録の値を下限にする）
  const scoreTeam = Math.max(teamCum, lastPlay?.score_team_after ?? 0);
  const scoreOpponent = Math.max(
    opponentCum,
    opponentTotalFromTable,
    lastPlay?.score_opponent_after ?? 0
  );

  // 打者インデックス: 最後に打席を完了した自チーム打者の次。
  // 走者のプレー（盗塁・盗塁死・牽制死・暴投・捕逸・牽制悪送球。batter_id は走者）・相手投手交代は打席継続中のプレーなので判定に使わない。
  // 相手打席（batter_id は自チーム投手のプレースホルダ）も打順の判定に使わない
  const active = state.currentBattingOrder.filter((e) => e.is_active);
  let currentBatterIndex = state.currentBatterIndex;
  const lastCompletedAtBat =
    [...plays]
      .reverse()
      .find((p) => !p.is_opponent_play && !isAtBatContinuing(p.play_result)) ?? null;
  if (lastCompletedAtBat && active.length > 0) {
    // 最後の打者がその後に交代で退いていれば（代走など）、同じ打順に入った選手の次から
    const lastBatterIndex = findActiveIndexOfSlot(
      state.currentBattingOrder,
      lastCompletedAtBat.batter_id
    );
    if (lastBatterIndex >= 0) {
      currentBatterIndex = (lastBatterIndex + 1) % active.length;
    }
  }

  // 延長回の自チームの攻撃で、その半イニングにまだプレーが無ければ（攻守交代直後の再開）タイブレークの走者を置く。
  // プレーがあれば最後のプレーの走者状況（runners_after。1つ目のプレーの runners_before にタイブレークの走者が入っている）を使う
  if (
    state.tiebreakMode !== null &&
    outs < 3 &&
    isTiebreakHalf(state, position.inning, position.half) &&
    !plays.some((p) => p.inning === position.inning && p.inning_half === position.half)
  ) {
    runners = getTiebreakRunners(
      { currentBattingOrder: state.currentBattingOrder, currentBatterIndex },
      state.tiebreakMode
    );
  }

  // 現在の投手は最後のプレーの投手（投手交代後のプレーがあればその投手）。
  // 最後のプレーより後に交代（投手交代・守備位置の変更）を記録していれば、交代を適用した後の投手
  const lastSubAt = subs.length > 0 ? subs[subs.length - 1].created_at : undefined;
  const subAfterLastPlay =
    !!lastSubAt && (!lastPlay?.created_at || lastSubAt > lastPlay.created_at);
  const currentPitcherId = subAfterLastPlay
    ? state.currentPitcherId
    : lastPlay?.pitcher_id ?? state.currentPitcherId;

  // 進行中の打席のカウント（投球は打席確定時にまとめて保存するため、games に都度保存した値から復元する）。
  // 3アウトのまま復元する場合（試合終了条件を満たした最後の半イニング）は打席が無いので 0
  const count = outs >= 3 ? { balls: 0, strikes: 0 } : restoreLiveCount(game, position);

  return {
    ...state,
    currentInning: position.inning,
    currentHalf: position.half,
    outs,
    balls: count.balls,
    strikes: count.strikes,
    runners,
    scoreTeam,
    scoreOpponent,
    inningScores,
    currentBatterIndex,
    currentPitcherId,
    // 自チーム投手の投球数は、現在の投手が守備時に投げた相手打席のみを合計する（前任投手の分は含めない）
    pitchCountInGame: calcPitchCountForPitcher(plays, currentPitcherId),
    // 打席途中の投球数は保存していないため、復元したカウント分（ファウルを除く最小値）とする
    pitchesThisAtBat: count.balls + count.strikes,
    // 相手投手（名前・投球数）はプレー記録の相手投手交代から復元する
    ...deriveOpponentPitcher(plays),
    playNumber: (lastPlay?.play_number ?? 0) + 1,
  };
}

// ============================================================
// replaySubstitutions
// ============================================================

/**
 * スタメンに交代記録を順に適用し直した打順表・投手を現在の状態に反映する（選手交代の取り消し用）
 *
 * 打順表（currentBattingOrder）・現在の投手・投手の投球数だけを置き換え、イニング・カウント・走者・
 * 得点・打者インデックスはそのままにする。交代の取り消しでは出場中の並びの位置が変わらない
 * （守備位置の変更は並びを変えず、控えとの交代は退いた選手の直後に入るため）。
 *
 * @param startingLineup スタメン（is_active = true、守備位置はスタメンの守備位置）
 * @param subs 適用する交代記録（記録順）
 * @param knownPlayers 名前・背番号を補う選手（控えを含む出場登録）
 * @param plays 投手の投球数を数え直すプレー記録
 */
export function replaySubstitutions(
  state: LiveGameState,
  startingLineup: LineupEntry[],
  subs: Substitution[],
  knownPlayers: LineupEntry[],
  plays: PlayByPlay[]
): LiveGameState {
  let replayed = createInitialState(
    state.gameId,
    state.teamId,
    startingLineup,
    state.totalInnings,
    state.isHome
  );
  for (const sub of subs) {
    replayed = recordSubstitution(replayed, sub);
  }
  const known = new Map(knownPlayers.map((e) => [e.player_id, e]));
  const currentBattingOrder = replayed.currentBattingOrder.map((e) => {
    if (e.player_name) return e;
    const registered = known.get(e.player_id);
    return registered
      ? { ...e, player_name: registered.player_name, player_number: registered.player_number }
      : e;
  });
  return {
    ...state,
    currentBattingOrder,
    currentPitcherId: replayed.currentPitcherId,
    pitchCountInGame: calcPitchCountForPitcher(plays, replayed.currentPitcherId),
  };
}

// runnersToList は外部から使えるようにエクスポート（stats-calculator で使用）
export { runnersToList };
