"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { flushSync } from "react-dom";
import dynamic from "next/dynamic";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay, EmptyState } from "@/components/ui/error-display";
import { PlayerAvatar } from "@/components/features/PlayerAvatar";
import { RankingBreakdownCard } from "@/components/features/ranking/ranking-breakdown-card";

const StatsBarChart = dynamic(
  () => import("@/components/features/charts/BarChart").then((m) => ({ default: m.StatsBarChart })),
  { ssr: false, loading: () => <div className="h-[250px] animate-pulse rounded-lg bg-gray-100" /> }
);
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import {
  getTeamAllPlayerStats,
  getTeamFitnessRecords,
} from "@/lib/supabase/queries/players";
import { GAME_TYPE_LABEL } from "@/lib/constants/game-labels";
import { METRIC_CONFIG, getVisibleMetrics } from "@/lib/utils/ranking-metrics";
import {
  MIN_AT_BATS,
  buildFitnessRanking,
  buildGameRanking,
  buildPlayerBreakdown,
  filterGameStats,
  isFitnessMetric,
  isRateMetric,
} from "@/lib/utils/ranking-stats";
import type {
  RankingEntry,
  RankingFitnessRecord,
  RankingGameCategory,
  RankingGameStats,
  RankingMetric,
  RankingPeriod,
} from "@/types";

const PERIOD_LABELS: Record<RankingPeriod, string> = {
  all: "通算",
  month: "今月",
  season: "今シーズン",
};

/** 試合種別の絞り込み（大会にはリーグ戦も含める） */
const GAME_CATEGORY_LABELS: Record<RankingGameCategory, string> = {
  all: "すべて",
  tournament: GAME_TYPE_LABEL.tournament,
  practice: GAME_TYPE_LABEL.practice,
};

const MEDAL_STYLES = [
  "bg-yellow-100 text-yellow-700 border-yellow-300",
  "bg-gray-100 text-gray-600 border-gray-300",
  "bg-orange-100 text-orange-700 border-orange-300",
];

export default function RankingPage() {
  const [metric, setMetric] = useState<RankingMetric>("batting_avg");
  const [period, setPeriod] = useState<RankingPeriod>("all");
  const [category, setCategory] = useState<RankingGameCategory>("all");
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const { currentTeam, isLoading: teamLoading } = useCurrentTeam();
  const [allStats, setAllStats] = useState<RankingGameStats[]>([]);
  const [fitnessRecords, setFitnessRecords] = useState<RankingFitnessRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const breakdownRef = useRef<HTMLDivElement>(null);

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
  // 体力測定の指標は期間・試合種別の絞り込みと選手の内訳の対象外
  const isFitness = effectiveMetric !== null && isFitnessMetric(effectiveMetric);

  useEffect(() => {
    if (teamLoading || !currentTeam) return;
    const load = async () => {
      try {
        const [stats, fitness] = await Promise.all([
          getTeamAllPlayerStats(currentTeam.id),
          getTeamFitnessRecords(currentTeam.id),
        ]);
        setAllStats(stats);
        setFitnessRecords(fitness);
      } catch {
        setError("データの取得に失敗しました");
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [currentTeam, teamLoading]);

  // 期間・試合種別で絞り込んだ試合成績（ランキングと内訳で同じものを使う）
  const filteredStats = useMemo(
    () => filterGameStats(allStats, period, category, new Date()),
    [allStats, period, category]
  );

  const rankings = useMemo((): RankingEntry[] => {
    if (!effectiveMetric) return [];
    if (isFitnessMetric(effectiveMetric)) {
      return buildFitnessRanking(fitnessRecords, effectiveMetric);
    }
    return buildGameRanking(filteredStats, effectiveMetric);
  }, [filteredStats, fitnessRecords, effectiveMetric]);

  // 選択中の選手（体力測定の指標のとき・切替後のランキングにいないときは null）
  const selectedEntry =
    isFitness || selectedPlayerId === null
      ? null
      : (rankings.find((r) => r.id === selectedPlayerId) ?? null);
  // 切替後のランキングにいない選手は選択そのものを解除する（条件を戻しても再選択されないようにする）。
  // 内訳の表示は selectedEntry からレンダー時に導出しているため、解除の方法によらず古い内訳は描画されない。
  // レンダー中に更新するのは、useEffect のように一度コミットしてから消すのではなく、
  // 余分なコミットを挟まずに state を消すため（React はこのコンポーネントを子の描画前に再レンダーする）
  if (selectedPlayerId !== null && selectedEntry === null) {
    setSelectedPlayerId(null);
  }

  // 選択中の選手の成績の内訳（ランキングと同じ絞り込み・集計から作るため合計はランキングの値と一致する）
  const breakdown = useMemo(() => {
    if (!selectedEntry || !effectiveMetric || isFitnessMetric(effectiveMetric)) return null;
    return buildPlayerBreakdown(filteredStats, selectedEntry.id, effectiveMetric);
  }, [filteredStats, selectedEntry, effectiveMetric]);

  const config = useMemo(
    () => (effectiveMetric ? METRIC_CONFIG[effectiveMetric] : null),
    [effectiveMetric]
  );
  const hasAtBatsCutoff = effectiveMetric !== null && isRateMetric(effectiveMetric);
  // 絞り込み後の成績はあるのに打数の足切りで誰も残らなかったか（空表示の文言の出し分け用）
  const isEmptyByAtBatsCutoff =
    hasAtBatsCutoff && rankings.length === 0 && filteredStats.length > 0;

  const chartData = useMemo(
    () =>
      rankings.map((r) => ({
        // テーブルと同じ「高久 幸誠 (4年)」の形式（1行表示はグラフ側の軸ラベルで担保する）
        name: r.grade != null ? `${r.name} (${r.grade}年)` : r.name,
        value: r.value,
      })),
    [rankings]
  );

  /** 選手の選択を切り替える（選択したときだけ内訳カードまでスクロールする） */
  const handleTogglePlayer = (playerId: string) => {
    if (selectedEntry?.id === playerId) {
      setSelectedPlayerId(null);
      return;
    }
    // 内訳カードを DOM に反映してからスクロールする（指標・絞り込みの切替ではスクロールしない）
    flushSync(() => setSelectedPlayerId(playerId));
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    breakdownRef.current?.scrollIntoView({
      behavior: reduceMotion ? "auto" : "smooth",
      block: "start",
    });
  };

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
        <div role="group" aria-label="期間" className="flex gap-2">
          {(Object.entries(PERIOD_LABELS) as [RankingPeriod, string][]).map(
            ([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setPeriod(key)}
                aria-pressed={period === key}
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

        {/* 試合種別（試合成績の指標のみ。体力測定の指標では使わないため出さない） */}
        {!isFitness && (
          <div role="group" aria-label="試合種別" className="flex gap-2">
            {(Object.entries(GAME_CATEGORY_LABELS) as [RankingGameCategory, string][]).map(
              ([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setCategory(key)}
                  aria-pressed={category === key}
                  className={`min-h-[44px] rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                    category === key
                      ? "bg-green-600 text-white"
                      : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                  }`}
                >
                  {label}
                </button>
              )
            )}
          </div>
        )}

        {/* 指標切替（非表示設定された指標は除外） */}
        <div role="group" aria-label="指標" className="flex flex-wrap gap-2">
          {visibleMetrics.map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setMetric(key)}
              aria-pressed={effectiveMetric === key}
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

        {hasAtBatsCutoff && (
          <div className="text-xs text-gray-400">
            ※ 打数{MIN_AT_BATS}以上の選手が対象
          </div>
        )}

        {rankings.length === 0 ? (
          <div className="py-12 text-center text-sm text-gray-400">
            {isEmptyByAtBatsCutoff ? `打数${MIN_AT_BATS}以上の選手がいません` : "データがありません"}
          </div>
        ) : (
          <>
            {!isFitness && (
              <p className="text-xs text-gray-500">
                選手をタップすると、成績の内訳を表示します
              </p>
            )}

            {/* 上位3名ハイライト */}
            <div className="grid grid-cols-3 gap-2">
              {rankings.slice(0, 3).map((r, i) => {
                const isSelected = selectedEntry?.id === r.id;
                // button の中に置けるよう span（block）で組む
                const content = (
                  <>
                    <span className="block text-lg font-bold">
                      {i === 0 ? "🥇" : i === 1 ? "🥈" : "🥉"}
                    </span>
                    <span className="block text-xs font-medium">{r.name}</span>
                    {r.grade != null && (
                      <span className="block text-[10px] text-gray-500">({r.grade}年)</span>
                    )}
                    <span className="mt-1 block text-lg font-bold">
                      {config.format(r.value)}
                      {config.unit && (
                        <span className="text-xs font-normal">{config.unit}</span>
                      )}
                    </span>
                  </>
                );
                return (
                  <Card
                    key={r.id}
                    className={`border ${MEDAL_STYLES[i]} text-center ${
                      isSelected ? "ring-2 ring-green-600" : ""
                    }`}
                  >
                    {isFitness ? (
                      <CardContent className="p-3">{content}</CardContent>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleTogglePlayer(r.id)}
                        aria-pressed={isSelected}
                        className="block h-full min-h-[44px] w-full rounded-xl p-3"
                      >
                        {content}
                      </button>
                    )}
                  </Card>
                );
              })}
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
                    {rankings.map((r, i) => {
                      const isSelected = selectedEntry?.id === r.id;
                      const nameLabel = (
                        <>
                          <span className="font-medium text-gray-900">{r.name}</span>
                          {r.grade != null && (
                            <span className="text-xs text-gray-400">({r.grade}年)</span>
                          )}
                        </>
                      );
                      return (
                        <tr
                          key={r.id}
                          // 行のどこをタップしても選択できるようにする（キーボード・支援技術は選手名のボタンで操作）
                          onClick={isFitness ? undefined : () => handleTogglePlayer(r.id)}
                          className={`border-b border-gray-50 ${
                            isFitness
                              ? ""
                              : isSelected
                                ? "cursor-pointer bg-green-50"
                                : "cursor-pointer hover:bg-gray-50"
                          }`}
                        >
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
                          <td className={isFitness ? "px-2 py-2" : "px-2 py-0"}>
                            <div className="flex items-center gap-1.5">
                              <PlayerAvatar
                                player={{ name: r.name, card_photo_url: r.card_photo_url }}
                                size="sm"
                              />
                              {isFitness ? (
                                nameLabel
                              ) : (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    // 行（tr）の onClick と二重に切り替わらないようにする
                                    e.stopPropagation();
                                    handleTogglePlayer(r.id);
                                  }}
                                  aria-pressed={isSelected}
                                  className="flex min-h-[44px] flex-1 items-center gap-1.5 text-left"
                                >
                                  {nameLabel}
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="px-2 py-2 text-right font-bold text-gray-900">
                            {config.format(r.value)}
                            {config.unit}
                          </td>
                        </tr>
                      );
                    })}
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

        {/* 選択中の選手の成績の内訳（画面の一番下） */}
        {selectedEntry && breakdown && !isFitnessMetric(effectiveMetric) && (
          <RankingBreakdownCard
            ref={breakdownRef}
            playerName={selectedEntry.name}
            metric={effectiveMetric}
            breakdown={breakdown}
            conditionLabel={`${PERIOD_LABELS[period]}・${GAME_CATEGORY_LABELS[category]}`}
          />
        )}
      </div>
    </div>
  );
}
