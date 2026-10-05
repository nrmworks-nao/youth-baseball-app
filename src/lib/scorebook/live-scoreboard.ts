/**
 * ホーム画面のライブスコアボード用ビューモデル（純粋関数。React に依存しない）
 *
 * ライブ入力画面の再開時と同じ状態復元（rebuildStateFromPlays）を通してから表示用に整形するため、
 * 攻守の判定・現在の打者・投手・投球数・アウト数・イニング別得点はライブ入力画面と一致する。
 *
 * 進行中の打席のボール・ストライクは、プレー記録ではなく games.live_balls / live_strikes から復元する
 * （投球は打席結果の確定時にまとめて保存するため、ライブ入力画面が投球ごとに games へ保存している）。
 * 保存時の現在位置（live_inning / live_half）が復元した現在位置と一致しない場合は 0 を表示する。
 * 投球ごとの保存は失敗しても入力を止めないため、通信状況によっては直前の値が表示されることがある。
 */

import type { GameLineup, InningScore } from "@/types";
import type { InningHalf, PlayByPlay, Substitution } from "@/types/scorebook";
import {
  getCurrentBatter,
  isRunnerScoredOnPlay,
  isTeamBatting,
  rebuildStateFromPlays,
  toInningScoreTable,
  type LiveGameSource,
} from "@/lib/scorebook/game-engine";
import { getRunnerPlayDisplayLabel } from "@/lib/constants/baseball";
import { isRunnerAdvanceResult } from "@/lib/scorebook/play-kinds";

/** 「直近のプレー」に表示する件数 */
export const LIVE_RECENT_PLAYS_LIMIT = 3;

export interface LiveScoreboardPlayer {
  name: string;
  /** 背番号（この試合の背番号 game_number があればそちら。不明なら null） */
  number: number | null;
}

/** 現在の打者（打順付き） */
export interface LiveScoreboardBatter extends LiveScoreboardPlayer {
  /** 打順（代打・代走で入った選手は入った打順。不明なら null） */
  battingOrder: number | null;
}

export interface LiveScoreboardPlay {
  id: string;
  inning: number;
  half: InningHalf;
  /** 打者名（走者のプレーでは走者名。相手投手交代など打者に紐づかないプレーは null） */
  batterName: string | null;
  /** 打者の背番号（この試合の背番号 game_number があればそちら。不明なら null） */
  batterNumber: number | null;
  /** 打者の打順（プレー記録の batting_order。無ければ出場登録の打順。不明なら null） */
  battingOrder: number | null;
  /** 結果の表示ラベル */
  label: string;
  /**
   * 走者のプレー（暴投・捕逸・牽制悪送球による進塁、牽制死）。打者名と結果を「→」でつながず
   * 「{走者名} 暴投で進塁」「{走者名} 牽制悪送球で進塁」「{走者名} 牽制死」の形で表示する
   */
  isRunnerAdvance: boolean;
  rbis: number;
}

export interface LiveScoreboard {
  inning: number;
  half: InningHalf;
  /** 自チームが攻撃中か（先攻は表、後攻は裏。ライブ入力画面と同じ判定） */
  teamBatting: boolean;
  balls: number;
  strikes: number;
  outs: number;
  scoreTeam: number;
  scoreOpponent: number;
  /** イニング別得点（進行中の半イニングを含む） */
  inningScores: InningScore[];
  /** 現在の打者（自チーム攻撃中のみ。ラインナップ未登録なら null） */
  batter: LiveScoreboardBatter | null;
  /** 現在の自チーム投手（未設定なら null） */
  pitcher: LiveScoreboardPlayer | null;
  /** 自チーム投手の投球数（現在の投手が守備時に投げた相手打席の pitch_count の合計。前任投手の分は含まない） */
  pitchCount: number;
  /** 直近の自チームのプレー（新しい順） */
  recentPlays: LiveScoreboardPlay[];
}

/** ラインナップ（スタメン・ベンチ）から選手の表示情報を引く */
function findLineupPlayer(lineups: GameLineup[], playerId: string): LiveScoreboardPlayer | null {
  if (!playerId) return null;
  const entry = lineups.find((l) => l.player_id === playerId);
  if (!entry) return null;
  return {
    name: entry.players?.name ?? entry.player?.name ?? "不明",
    // この試合の背番号（game_number）があればそちらを表示
    number: entry.game_number ?? entry.players?.number ?? entry.player?.number ?? null,
  };
}

function toRecentPlay(play: PlayByPlay, lineups: GameLineup[]): LiveScoreboardPlay {
  const base = {
    id: play.id ?? `play-${play.play_number}`,
    inning: play.inning,
    half: play.inning_half,
  };
  // 相手投手交代は打席途中の特殊プレー（batter_id はプレースホルダ）なので打者名を出さない
  if (play.play_result === "opponent_pitcher_change") {
    return {
      ...base,
      batterName: null,
      batterNumber: null,
      battingOrder: null,
      label: play.notes ? `相手投手交代（${play.notes}）` : "相手投手交代",
      isRunnerAdvance: false,
      rbis: 0,
    };
  }
  const lineupPlayer = findLineupPlayer(lineups, play.batter_id);
  const lineupEntry = lineups.find((l) => l.player_id === play.batter_id);
  const batterName = play.batter?.name ?? lineupPlayer?.name ?? "不明";
  // 背番号はこの試合の背番号（game_number）を優先し、無ければ選手の背番号
  const batterNumber = lineupPlayer?.number ?? play.batter?.number ?? null;
  // 打順はプレー記録の値（控えから出た選手でも打席時の打順が入る）を優先し、無ければ出場登録の打順
  const battingOrder =
    play.batting_order > 0 ? play.batting_order : (lineupEntry?.batting_order ?? null);
  // 暴投・捕逸・牽制悪送球による進塁と牽制死は batter_id が走者。暴投・捕逸・牽制悪送球で生還した場合は
  // 「暴投で生還」「捕逸で生還」「牽制悪送球で生還」と表示する
  // （盗塁・盗塁死は従来どおり「→ 盗塁」の形）
  const isRunnerAdvance =
    isRunnerAdvanceResult(play.play_result) || play.play_result === "picked_off";
  const label = getRunnerPlayDisplayLabel(play.play_result, isRunnerScoredOnPlay(play));
  return {
    ...base,
    batterName,
    batterNumber,
    battingOrder,
    label,
    isRunnerAdvance,
    rbis: play.rbis,
  };
}

/**
 * 進行中の試合のプレー記録からライブスコアボードの表示内容を組み立てる
 * @param game 進行中の試合（LiveGameSummary など LiveGameSource を満たす行）
 * @param lineups game_lineups（スタメン・ベンチ。選手名・背番号の解決に使う）
 * @param plays game_play_by_play（inning / play_number 昇順）
 * @param subs game_substitutions（時系列順）
 */
export function buildLiveScoreboard(
  game: LiveGameSource,
  lineups: GameLineup[],
  plays: PlayByPlay[],
  subs: Substitution[]
): LiveScoreboard {
  const state = rebuildStateFromPlays(game, lineups, plays, subs);
  const teamBatting = isTeamBatting(state.currentHalf, state.isHome);

  // 現在の打者は自チームの攻撃中のみ（相手の打者は記録していない）
  // 打順は打順表（交代を反映済み）の値を使う。代打・代走で入った選手は入った打順になる
  const batterEntry = teamBatting ? getCurrentBatter(state) : undefined;
  const batter: LiveScoreboardBatter | null = batterEntry
    ? {
        ...(findLineupPlayer(lineups, batterEntry.player_id) ?? {
          name: batterEntry.player_name,
          number: batterEntry.player_number,
        }),
        battingOrder: batterEntry.batting_order > 0 ? batterEntry.batting_order : null,
      }
    : null;

  // 直近のプレーは自チームの打席のみ（相手打席は batter_id が投手のプレースホルダ）
  const recentPlays = plays
    .filter((p) => !p.is_opponent_play)
    .slice(-LIVE_RECENT_PLAYS_LIMIT)
    .reverse()
    .map((p) => toRecentPlay(p, lineups));

  return {
    inning: state.currentInning,
    half: state.currentHalf,
    teamBatting,
    balls: state.balls,
    strikes: state.strikes,
    outs: state.outs,
    scoreTeam: state.scoreTeam,
    scoreOpponent: state.scoreOpponent,
    inningScores: toInningScoreTable(state),
    batter,
    pitcher: findLineupPlayer(lineups, state.currentPitcherId),
    pitchCount: state.pitchCountInGame,
    recentPlays,
  };
}
