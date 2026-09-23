/**
 * ランキングの集計ユーティリティ（F-RANK-001）
 *
 * 試合成績を期間・試合種別で絞り込み、選手ごとに集計してランキングと選手ごとの内訳を作る。
 * ランキングの値と内訳の合計行は、どちらも aggregatePlayerStats → calcMetricValue を
 * 通すため必ず一致する。体力測定の指標（遠投・50m走）は各選手の最新記録で順位を付ける。
 */

import { aggregatePlayerStats } from "@/lib/utils/baseball";
import { getPeriodRange } from "@/lib/utils/game-records";
import type {
  AggregatedStats,
  GameType,
  RankingBreakdown,
  RankingEntry,
  RankingFitnessMetric,
  RankingFitnessRecord,
  RankingGameCategory,
  RankingGameMetric,
  RankingGameStats,
  RankingGameStatsWithGame,
  RankingMetric,
  RankingPeriod,
} from "@/types";

/** 打率・OPS の足切り（集計対象の打数がこの値以上の選手のみランキングに載せる） */
export const MIN_AT_BATS = 10;

/** 体力測定の記録から算出する指標 */
const FITNESS_METRICS: readonly RankingMetric[] = ["throw_distance", "sprint_50m"];

/** 打数で足切りする率系の指標 */
const RATE_METRICS: readonly RankingMetric[] = ["batting_avg", "ops"];

/** 試合種別の絞り込みに含める games.game_type（大会にはリーグ戦も含める） */
const GAME_CATEGORY_TYPES: Record<Exclude<RankingGameCategory, "all">, readonly GameType[]> = {
  tournament: ["tournament", "league"],
  practice: ["practice"],
};

/** 体力測定の指標か（期間・試合種別の絞り込みと内訳の対象外） */
export function isFitnessMetric(metric: RankingMetric): metric is RankingFitnessMetric {
  return FITNESS_METRICS.includes(metric);
}

/** 打数で足切りする率系の指標か（打率・OPS） */
export function isRateMetric(metric: RankingMetric): boolean {
  return RATE_METRICS.includes(metric);
}

/** 試合種別が絞り込み条件に合うか */
export function matchesGameCategory(gameType: GameType, category: RankingGameCategory): boolean {
  if (category === "all") return true;
  return GAME_CATEGORY_TYPES[category].includes(gameType);
}

/**
 * 期間・試合種別で試合成績を絞り込む（ランキングと内訳で共用）
 *
 * 期間の境界は対戦成績画面と同じ getPeriodRange（JST 基準。シーズンは 4/1〜翌3/31）。
 * 試合情報が取得できない行は試合日・種別で判定できず内訳にも出せないため除く。
 * @param now 期間の基準日時（今月・今シーズンの判定に使う）
 */
export function filterGameStats(
  stats: RankingGameStats[],
  period: RankingPeriod,
  category: RankingGameCategory,
  now: Date
): RankingGameStatsWithGame[] {
  const range = getPeriodRange(period, now);
  return stats.filter(
    (s): s is RankingGameStatsWithGame =>
      s.games != null &&
      matchesGameCategory(s.games.game_type, category) &&
      (!range || (s.games.game_date >= range.start && s.games.game_date <= range.end))
  );
}

/**
 * 集計済みの成績から指標値を算出する（ランキングの値・内訳の合計行で共用）
 * 打数 0 の打率・OPS は算出できないため null（ランキングの対象外）
 */
export function calcMetricValue(metric: RankingGameMetric, totals: AggregatedStats): number | null {
  switch (metric) {
    case "batting_avg":
      return totals.batting_average;
    case "home_runs":
      return totals.home_runs;
    case "rbis":
      return totals.rbis;
    case "stolen_bases":
      return totals.stolen_bases;
    case "ops":
      return totals.ops;
  }
}

/** 選手ごとに試合成績をまとめる（Map は初出順を保つため、同値の選手の並びは取得順になる） */
function groupByPlayer(
  stats: RankingGameStatsWithGame[]
): Map<string, RankingGameStatsWithGame[]> {
  const groups = new Map<string, RankingGameStatsWithGame[]>();
  for (const s of stats) {
    const rows = groups.get(s.player_id);
    if (rows) {
      rows.push(s);
    } else {
      groups.set(s.player_id, [s]);
    }
  }
  return groups;
}

/**
 * 試合成績の指標のランキングを作る（値の大きい順）
 * @param stats filterGameStats で絞り込んだ試合成績
 */
export function buildGameRanking(
  stats: RankingGameStatsWithGame[],
  metric: RankingGameMetric
): RankingEntry[] {
  const entries: RankingEntry[] = [];
  for (const rows of groupByPlayer(stats).values()) {
    const totals = aggregatePlayerStats(rows);
    const value = calcMetricValue(metric, totals);
    if (value === null) continue;
    const { players } = rows[0];
    entries.push({
      id: players.id,
      name: players.name,
      grade: players.grade,
      value,
      at_bats: totals.at_bats,
      card_photo_url: players.card_photo_url,
    });
  }

  // 打率系は足切り
  const filtered = isRateMetric(metric)
    ? entries.filter((e) => (e.at_bats ?? 0) >= MIN_AT_BATS)
    : entries;

  filtered.sort((a, b) => b.value - a.value);
  return filtered;
}

/** 試合日の新しい順（同日の試合は取得順に左右されないよう game_id で並びを固定する） */
function compareByGameDateDesc(a: RankingGameStatsWithGame, b: RankingGameStatsWithGame): number {
  if (a.games.game_date !== b.games.game_date) {
    return a.games.game_date < b.games.game_date ? 1 : -1;
  }
  if (a.game_id === b.game_id) return 0;
  return a.game_id < b.game_id ? -1 : 1;
}

/**
 * 選手ごとの成績の内訳（集計に使った全試合と合計）を作る
 * 値が 0 の試合も含める。該当する試合がなければ null
 * @param stats filterGameStats で絞り込んだ試合成績（ランキングと同じもの）
 */
export function buildPlayerBreakdown(
  stats: RankingGameStatsWithGame[],
  playerId: string,
  metric: RankingGameMetric
): RankingBreakdown | null {
  const rows = stats.filter((s) => s.player_id === playerId).sort(compareByGameDateDesc);
  if (rows.length === 0) return null;
  const totals = aggregatePlayerStats(rows);
  return { rows, totals, value: calcMetricValue(metric, totals) };
}

/**
 * 体力測定の指標のランキングを作る（各選手の最新記録を使用）
 * 50m走は小さいほど良いため昇順、遠投は降順
 */
export function buildFitnessRanking(
  records: RankingFitnessRecord[],
  metric: RankingFitnessMetric
): RankingEntry[] {
  const playerLatest = new Map<string, RankingFitnessRecord>();
  for (const r of records) {
    const existing = playerLatest.get(r.player_id);
    if (!existing || r.measured_at > existing.measured_at) {
      playerLatest.set(r.player_id, r);
    }
  }

  const entries: RankingEntry[] = [];
  for (const [, record] of playerLatest) {
    const val = metric === "throw_distance" ? record.throw_distance : record.sprint_50m;
    if (val == null) continue;
    entries.push({
      id: record.players.id,
      name: record.players.name,
      grade: record.players.grade,
      value: val,
      card_photo_url: record.players.card_photo_url,
    });
  }

  if (metric === "sprint_50m") {
    entries.sort((a, b) => a.value - b.value);
  } else {
    entries.sort((a, b) => b.value - a.value);
  }
  return entries;
}
