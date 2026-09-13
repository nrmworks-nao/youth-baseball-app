/**
 * 野球統計ユーティリティ関数
 * 打率・OPS・防御率などの計算ロジックを一元管理する（F-STAT-003/004）
 *
 * 計算関数は分母が0（データなし）の場合に null を返す。
 * 表示側は formatRate3 / formatRate2 で "---" に変換する。
 */

import type { PlayerGameStats, AggregatedStats } from "@/types";

// === 投球回 ===
//
// innings_pitched の保存形式は野球表記（小数部 .1 = 1アウト = ⅓、.2 = 2アウト = ⅔。
// stats-calculator の toPlayerGameStats 参照。DB 列は numeric(4,1)）。
// 計算（防御率・WHIP・通算）では 3分の1 単位に直してから扱い、表示は「6⅓」「6⅔」の分数にそろえる。

/**
 * 投球回を整数部と 3分の1 単位（0〜2）に分解する
 * 野球表記（.1 / .2）を基本とし、旧データや手入力の 3分の1 表記（.3 / .7 など）も受け付ける
 */
function splitInningsPitched(inningsPitched: number): { full: number; thirds: number } {
  const full = Math.floor(inningsPitched);
  const tenths = Math.round((inningsPitched - full) * 10);
  if (tenths === 0) return { full, thirds: 0 };
  if (tenths === 2) return { full, thirds: 2 }; // 野球表記の 2アウト
  return { full, thirds: tenths < 5 ? 1 : 2 }; // .1 / .3 → ⅓、.6 / .7 → ⅔
}

/** 投球回（野球表記）をアウト数に変換する（2.2 → 8） */
export function inningsPitchedToOuts(inningsPitched: number): number {
  const { full, thirds } = splitInningsPitched(inningsPitched);
  return full * 3 + thirds;
}

/** アウト数を投球回（野球表記）に変換する（8 → 2.2） */
export function outsToInningsPitched(outs: number): number {
  return Math.floor(outs / 3) + (outs % 3) / 10;
}

/** 投球回（野球表記）を計算用の実数に変換する（2.2 → 2.666...） */
export function inningsPitchedToDecimal(inningsPitched: number): number {
  return inningsPitchedToOuts(inningsPitched) / 3;
}

/**
 * innings_pitched を「6⅓」「6⅔」の形式に変換する
 * 例: 6 → "6", 6.1 → "6⅓", 6.2 → "6⅔"
 */
export function formatInningsPitched(inningsPitched: number): string {
  const { full, thirds } = splitInningsPitched(inningsPitched);
  if (thirds === 0) return `${full}`;
  return thirds === 1 ? `${full}⅓` : `${full}⅔`;
}

// === 打撃指標 ===

/** 打率 = 安打 ÷ 打数（打数0は null） */
export function calcBattingAverage(hits: number, atBats: number): number | null {
  if (atBats === 0) return null;
  return hits / atBats;
}

/** 出塁率 = (安打 + 四球 + 死球) ÷ (打数 + 四球 + 死球 + 犠飛)（分母0は null） */
export function calcOnBasePercentage(
  hits: number,
  walks: number,
  hitByPitch: number,
  atBats: number,
  sacrificeFlies: number
): number | null {
  const denom = atBats + walks + hitByPitch + sacrificeFlies;
  if (denom === 0) return null;
  return (hits + walks + hitByPitch) / denom;
}

/** 塁打数 = 単打 + 二塁打×2 + 三塁打×3 + 本塁打×4 */
export function calcTotalBases(
  hits: number,
  doubles: number,
  triples: number,
  homeRuns: number
): number {
  const singles = hits - doubles - triples - homeRuns;
  return singles + doubles * 2 + triples * 3 + homeRuns * 4;
}

/** 長打率 = 塁打数 ÷ 打数（打数0は null） */
export function calcSluggingPercentage(
  hits: number,
  doubles: number,
  triples: number,
  homeRuns: number,
  atBats: number
): number | null {
  if (atBats === 0) return null;
  return calcTotalBases(hits, doubles, triples, homeRuns) / atBats;
}

/** OPS = 出塁率 + 長打率 */
export function calcOPS(obp: number, slg: number): number {
  return obp + slg;
}

// === 投手指標 ===

/**
 * 防御率 = 自責点 × 規定イニング ÷ 投球回（投球回0は null）
 * @param regulationInnings 規定イニング。試合の total_innings を渡す（省略時は少年野球の7イニング）
 */
export function calcERA(
  earnedRuns: number,
  inningsPitched: number,
  regulationInnings: number = 7
): number | null {
  const innings = inningsPitchedToDecimal(inningsPitched);
  if (innings === 0) return null;
  return (earnedRuns * regulationInnings) / innings;
}

/** WHIP = (被安打 + 与四球) ÷ 投球回（投球回0は null） */
export function calcWHIP(
  hitsAllowed: number,
  walksAllowed: number,
  inningsPitched: number
): number | null {
  const innings = inningsPitchedToDecimal(inningsPitched);
  if (innings === 0) return null;
  return (hitsAllowed + walksAllowed) / innings;
}

// === 守備指標 ===

/** 守備率 = (刺殺 + 補殺) ÷ (刺殺 + 補殺 + 失策)（守備機会0は null） */
export function calcFieldingPercentage(
  putouts: number,
  assists: number,
  errors: number
): number | null {
  const total = putouts + assists + errors;
  if (total === 0) return null;
  return (putouts + assists) / total;
}

// === 表示フォーマット ===

/** 率系（打率・出塁率・守備率など）を3桁表示。null は "---" */
export function formatRate3(value: number | null): string {
  return value === null ? "---" : value.toFixed(3);
}

/** 防御率・WHIP などを2桁表示。null は "---" */
export function formatRate2(value: number | null): string {
  return value === null ? "---" : value.toFixed(2);
}

// === 通算集計 ===

/**
 * 試合ごとの成績配列から通算成績を集計する
 * ※ 死球・犠飛は player_game_stats に存在しないため 0 として扱う
 */
export function aggregatePlayerStats(gameStats: PlayerGameStats[]): AggregatedStats {
  const sum = (fn: (s: PlayerGameStats) => number) =>
    gameStats.reduce((acc, s) => acc + fn(s), 0);

  const at_bats = sum((s) => s.at_bats);
  const hits = sum((s) => s.hits);
  const doubles = sum((s) => s.doubles);
  const triples = sum((s) => s.triples);
  const home_runs = sum((s) => s.home_runs);
  const walks = sum((s) => s.walks);
  // 投球回は野球表記（.1 / .2）なので、そのまま足さずアウト数に直して合算する（2.2 + 2.2 = 5.1）
  const innings_pitched = outsToInningsPitched(sum((s) => inningsPitchedToOuts(s.innings_pitched)));
  const earned_runs = sum((s) => s.earned_runs);
  const hits_allowed = sum((s) => s.hits_allowed);
  const walks_allowed = sum((s) => s.walks_allowed);
  const putouts = sum((s) => s.putouts);
  const assists = sum((s) => s.assists);
  const errors = sum((s) => s.errors);

  const on_base_percentage = calcOnBasePercentage(hits, walks, 0, at_bats, 0);
  const slugging_percentage = calcSluggingPercentage(
    hits,
    doubles,
    triples,
    home_runs,
    at_bats
  );

  return {
    games: gameStats.length,
    at_bats,
    hits,
    doubles,
    triples,
    home_runs,
    rbis: sum((s) => s.rbis),
    walks,
    strikeouts: sum((s) => s.strikeouts),
    stolen_bases: sum((s) => s.stolen_bases),
    sacrifice_hits: sum((s) => s.sacrifice_hits),
    innings_pitched,
    earned_runs,
    hits_allowed,
    walks_allowed,
    strikeouts_pitched: sum((s) => s.strikeouts_pitched),
    wins: gameStats.filter((s) => s.is_winning_pitcher).length,
    losses: gameStats.filter((s) => s.is_losing_pitcher).length,
    putouts,
    assists,
    errors,
    batting_average: calcBattingAverage(hits, at_bats),
    on_base_percentage,
    slugging_percentage,
    ops:
      on_base_percentage !== null && slugging_percentage !== null
        ? calcOPS(on_base_percentage, slugging_percentage)
        : null,
    era: calcERA(earned_runs, innings_pitched),
    whip: calcWHIP(hits_allowed, walks_allowed, innings_pitched),
    fielding_percentage: calcFieldingPercentage(putouts, assists, errors),
  };
}
