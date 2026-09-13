"use client";

import { useState, useEffect, useMemo } from "react";
import dynamic from "next/dynamic";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay, EmptyState } from "@/components/ui/error-display";
import { PlayerAvatar } from "@/components/features/PlayerAvatar";

const StatsBarChart = dynamic(
  () => import("@/components/features/charts/BarChart").then((m) => ({ default: m.StatsBarChart })),
  { ssr: false, loading: () => <div className="h-[250px] animate-pulse rounded-lg bg-gray-100" /> }
);
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import {
  getTeamAllPlayerStats,
  getTeamFitnessRecords,
} from "@/lib/supabase/queries/players";
import { METRIC_CONFIG, getVisibleMetrics } from "@/lib/utils/ranking-metrics";
import {
  calcBattingAverage,
  calcOnBasePercentage,
  calcSluggingPercentage,
  calcOPS,
} from "@/lib/utils/baseball";
import type {
  PlayerGameStats,
  PlayerFitnessRecord,
  RankingMetric,
  RankingPeriod,
} from "@/types";

const PERIOD_LABELS: Record<RankingPeriod, string> = {
  all: "通算",
  month: "今月",
  season: "今シーズン",
};

const MIN_AT_BATS = 10;

const MEDAL_STYLES = [
  "bg-yellow-100 text-yellow-700 border-yellow-300",
  "bg-gray-100 text-gray-600 border-gray-300",
  "bg-orange-100 text-orange-700 border-orange-300",
];

type StatsWithPlayer = PlayerGameStats & {
  players: { id: string; name: string; grade?: number | null; card_photo_url?: string };
};
type FitnessWithPlayer = PlayerFitnessRecord & {
  players: { id: string; name: string; grade?: number | null; card_photo_url?: string };
};

interface RankingEntry {
  /** 選手ID（一覧の key。背番号は大会ごとにしか付かないため使わない） */
  id: string;
  name: string;
  /** 学年（未設定なら null） */
  grade?: number | null;
  value: number;
  at_bats?: number;
  card_photo_url?: string;
}

function getSeasonRange(): { start: string; end: string } {
  const now = new Date();
  const year = now.getMonth() < 3 ? now.getFullYear() - 1 : now.getFullYear();
  return {
    start: `${year}-04-01`,
    end: `${year + 1}-03-31`,
  };
}

function getMonthRange(): { start: string; end: string } {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const lastDay = new Date(year, now.getMonth() + 1, 0).getDate();
  return {
    start: `${year}-${month}-01`,
    end: `${year}-${month}-${lastDay}`,
  };
}

export default function RankingPage() {
  const [metric, setMetric] = useState<RankingMetric>("batting_avg");
  const [period, setPeriod] = useState<RankingPeriod>("all");
  const { currentTeam, isLoading: teamLoading } = useCurrentTeam();
  const [allStats, setAllStats] = useState<StatsWithPlayer[]>([]);
  const [fitnessRecords, setFitnessRecords] = useState<FitnessWithPlayer[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // 監督が非表示に設定した指標を除外（F-RANK-002）
  const visibleMetrics = useMemo(
    () => getVisibleMetrics(currentTeam?.ranking_config),
    [currentTeam]
  );

  // 選択中の指標が非表示になった場合は先頭の表示可能な指標へレンダー時にフォールバック
  // （useEffect による遅延切替だと非表示指標が1フレーム描画されるためレンダー時に導出する）
  // 全指標が非表示の場合は null となり、ランキングの計算・描画をスキップする
  const effectiveMetric: RankingMetric | null = visibleMetrics.includes(metric)
    ? metric
    : (visibleMetrics[0] ?? null);

  useEffect(() => {
    if (teamLoading || !currentTeam) return;
    const load = async () => {
      try {
        const [stats, fitness] = await Promise.all([
          getTeamAllPlayerStats(currentTeam.id),
          getTeamFitnessRecords(currentTeam.id),
        ]);
        setAllStats(stats as StatsWithPlayer[]);
        setFitnessRecords(fitness as FitnessWithPlayer[]);
      } catch {
        setError("データの取得に失敗しました");
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [currentTeam, teamLoading]);

  const rankings = useMemo((): RankingEntry[] => {
    if (!effectiveMetric) return [];
    const metric = effectiveMetric;
    const isFitnessMetric = ["throw_distance", "sprint_50m"].includes(metric);

    if (isFitnessMetric) {
      // 体力指標: 各選手の最新記録を使用
      const playerLatest = new Map<string, FitnessWithPlayer>();
      for (const r of fitnessRecords) {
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

      // 50m走は昇順（小さいほど良い）、遠投は降順
      if (metric === "sprint_50m") {
        entries.sort((a, b) => a.value - b.value);
      } else {
        entries.sort((a, b) => b.value - a.value);
      }
      return entries;
    }

    // 打撃指標: 期間フィルタリング + 集計
    let filteredStats = allStats;
    if (period === "month") {
      const { start, end } = getMonthRange();
      filteredStats = allStats.filter((s) => {
        const gameDate = (s as unknown as { games?: { game_date: string } }).games?.game_date;
        if (!gameDate) return true;
        return gameDate >= start && gameDate <= end;
      });
    } else if (period === "season") {
      const { start, end } = getSeasonRange();
      filteredStats = allStats.filter((s) => {
        const gameDate = (s as unknown as { games?: { game_date: string } }).games?.game_date;
        if (!gameDate) return true;
        return gameDate >= start && gameDate <= end;
      });
    }

    // 選手ごとに集計
    const playerAgg = new Map<
      string,
      {
        id: string;
        name: string;
        grade?: number | null;
        card_photo_url?: string;
        at_bats: number;
        hits: number;
        doubles: number;
        triples: number;
        home_runs: number;
        rbis: number;
        walks: number;
        stolen_bases: number;
        hbp: number;
        sf: number;
      }
    >();

    for (const s of filteredStats) {
      const pid = s.player_id;
      const existing = playerAgg.get(pid);
      if (existing) {
        existing.at_bats += s.at_bats;
        existing.hits += s.hits;
        existing.doubles += s.doubles;
        existing.triples += s.triples;
        existing.home_runs += s.home_runs;
        existing.rbis += s.rbis;
        existing.walks += s.walks;
        existing.stolen_bases += s.stolen_bases;
      } else {
        playerAgg.set(pid, {
          id: s.players.id,
          name: s.players.name,
          grade: s.players.grade,
          card_photo_url: s.players.card_photo_url,
          at_bats: s.at_bats,
          hits: s.hits,
          doubles: s.doubles,
          triples: s.triples,
          home_runs: s.home_runs,
          rbis: s.rbis,
          walks: s.walks,
          stolen_bases: s.stolen_bases,
          hbp: 0,
          sf: 0,
        });
      }
    }

    const entries: RankingEntry[] = [];
    for (const [, agg] of playerAgg) {
      let value: number;
      switch (metric) {
        case "batting_avg":
          if (agg.at_bats === 0) continue;
          value = calcBattingAverage(agg.hits, agg.at_bats) ?? 0;
          break;
        case "home_runs":
          value = agg.home_runs;
          break;
        case "rbis":
          value = agg.rbis;
          break;
        case "stolen_bases":
          value = agg.stolen_bases;
          break;
        case "ops": {
          if (agg.at_bats === 0) continue;
          const obp =
            calcOnBasePercentage(agg.hits, agg.walks, agg.hbp, agg.at_bats, agg.sf) ?? 0;
          const slg =
            calcSluggingPercentage(
              agg.hits,
              agg.doubles,
              agg.triples,
              agg.home_runs,
              agg.at_bats
            ) ?? 0;
          value = calcOPS(obp, slg);
          break;
        }
        default:
          continue;
      }
      entries.push({
        id: agg.id,
        name: agg.name,
        grade: agg.grade,
        value,
        at_bats: agg.at_bats,
        card_photo_url: agg.card_photo_url,
      });
    }

    // 打率系は足切り
    const isBattingRate = ["batting_avg", "ops"].includes(metric);
    const filtered = isBattingRate
      ? entries.filter((e) => (e.at_bats ?? 0) >= MIN_AT_BATS)
      : entries;

    filtered.sort((a, b) => b.value - a.value);
    return filtered;
  }, [allStats, fitnessRecords, effectiveMetric, period]);

  const config = useMemo(
    () => (effectiveMetric ? METRIC_CONFIG[effectiveMetric] : null),
    [effectiveMetric]
  );
  const isBattingMetric = useMemo(
    () => effectiveMetric !== null && ["batting_avg", "ops"].includes(effectiveMetric),
    [effectiveMetric]
  );

  const chartData = useMemo(
    () =>
      rankings.map((r) => ({
        // テーブルと同じ「高久 幸誠 (4年)」の形式（1行表示はグラフ側の軸ラベルで担保する）
        name: r.grade != null ? `${r.name} (${r.grade}年)` : r.name,
        value: r.value,
      })),
    [rankings]
  );

  if (teamLoading || isLoading) return <Loading className="min-h-screen" />;
  if (error) return <ErrorDisplay message={error} />;

  // 監督が全指標を非表示にした場合はランキングを一切表示しない（F-RANK-002）
  if (visibleMetrics.length === 0 || !effectiveMetric || !config) {
    return (
      <div className="flex flex-col">
        <div className="border-b border-gray-200 bg-white px-4 py-3">
          <h2 className="text-base font-bold text-gray-900">ランキング</h2>
        </div>
        <EmptyState
          title="ランキングは現在公開されていません"
          description="チームの設定によりランキングの表示を停止しています"
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      {/* ヘッダー */}
      <div className="border-b border-gray-200 bg-white px-4 py-3">
        <h2 className="text-base font-bold text-gray-900">ランキング</h2>
      </div>

      <div className="space-y-4 p-4">
        {/* 期間 */}
        <div className="flex gap-2">
          {(Object.entries(PERIOD_LABELS) as [RankingPeriod, string][]).map(
            ([key, label]) => (
              <button
                key={key}
                onClick={() => setPeriod(key)}
                className={`min-h-[44px] rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                  period === key
                    ? "bg-green-600 text-white"
                    : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                }`}
              >
                {label}
              </button>
            )
          )}
        </div>

        {/* 指標切替（非表示設定された指標は除外） */}
        <div className="flex flex-wrap gap-2">
          {visibleMetrics.map((key) => (
            <button
              key={key}
              onClick={() => setMetric(key)}
              className={`min-h-[44px] rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                effectiveMetric === key
                  ? "bg-green-100 text-green-700 ring-1 ring-green-300"
                  : "bg-white text-gray-600 ring-1 ring-gray-200 hover:bg-gray-50"
              }`}
            >
              {METRIC_CONFIG[key].label}
            </button>
          ))}
        </div>

        {isBattingMetric && (
          <div className="text-xs text-gray-400">
            ※ 打席数{MIN_AT_BATS}以上の選手が対象
          </div>
        )}

        {rankings.length === 0 ? (
          <div className="py-12 text-center text-sm text-gray-400">
            データがありません
          </div>
        ) : (
          <>
            {/* 上位3名ハイライト */}
            <div className="grid grid-cols-3 gap-2">
              {rankings.slice(0, 3).map((r, i) => (
                <Card
                  key={r.id}
                  className={`border ${MEDAL_STYLES[i]} text-center`}
                >
                  <CardContent className="p-3">
                    <div className="text-lg font-bold">
                      {i === 0 ? "🥇" : i === 1 ? "🥈" : "🥉"}
                    </div>
                    <div className="text-xs font-medium">{r.name}</div>
                    {r.grade != null && (
                      <div className="text-[10px] text-gray-500">({r.grade}年)</div>
                    )}
                    <div className="mt-1 text-lg font-bold">
                      {config.format(r.value)}
                      {config.unit && (
                        <span className="text-xs font-normal">{config.unit}</span>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>

            {/* 棒グラフ */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">{config.label}ランキング</CardTitle>
              </CardHeader>
              <CardContent>
                <StatsBarChart
                  data={chartData}
                  height={Math.max(250, rankings.length * 40)}
                  layout="vertical"
                  valueLabel={config.label}
                  highlightTop={3}
                />
              </CardContent>
            </Card>

            {/* テーブル */}
            <Card>
              <CardContent className="px-2 py-4">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-gray-200">
                      <th className="px-2 py-1.5 text-center font-medium text-gray-500">
                        順位
                      </th>
                      <th className="px-2 py-1.5 text-left font-medium text-gray-500">
                        選手
                      </th>
                      <th className="px-2 py-1.5 text-right font-medium text-gray-500">
                        {config.label}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rankings.map((r, i) => (
                      <tr key={r.id} className="border-b border-gray-50">
                        <td className="px-2 py-2 text-center">
                          {i < 3 ? (
                            <span
                              className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${MEDAL_STYLES[i]}`}
                            >
                              {i + 1}
                            </span>
                          ) : (
                            <span className="text-gray-500">{i + 1}</span>
                          )}
                        </td>
                        <td className="px-2 py-2">
                          <div className="flex items-center gap-1.5">
                            <PlayerAvatar
                              player={{ name: r.name, card_photo_url: r.card_photo_url }}
                              size="sm"
                            />
                            <span className="font-medium text-gray-900">
                              {r.name}
                            </span>
                            {r.grade != null && (
                              <span className="text-xs text-gray-400">({r.grade}年)</span>
                            )}
                          </div>
                        </td>
                        <td className="px-2 py-2 text-right font-bold text-gray-900">
                          {config.format(r.value)}
                          {config.unit}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          </>
        )}

        {/* 選択中の指標の説明（データの有無にかかわらず表示） */}
        {config.description && (
          <div className="rounded-lg bg-gray-50 p-3">
            <p className="text-xs text-gray-500">
              <span className="font-medium text-gray-700">{config.label}</span>
              ：{config.description}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
