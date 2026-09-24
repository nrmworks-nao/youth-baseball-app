"use client";

import { useId, type Ref } from "react";
import Link from "next/link";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { getGameTypeLabel } from "@/lib/constants/game-labels";
import { formatJstDateSlash } from "@/lib/utils/datetime";
import { METRIC_CONFIG } from "@/lib/utils/ranking-metrics";
import { isRateMetric } from "@/lib/utils/ranking-stats";
import type { RankingBreakdown, RankingGameMetric } from "@/types";

/** 内訳に表示する成績の項目（試合ごとの行と合計行で共通のキー） */
type BreakdownColumnKey =
  | "at_bats"
  | "hits"
  | "doubles"
  | "triples"
  | "home_runs"
  | "walks"
  | "rbis"
  | "stolen_bases";

const COLUMN_LABELS: Record<BreakdownColumnKey, string> = {
  at_bats: "打数",
  hits: "安打",
  doubles: "二塁打",
  triples: "三塁打",
  home_runs: "本塁打",
  walks: "四球",
  rbis: "打点",
  stolen_bases: "盗塁",
};

/** 指標ごとに内訳へ出す列（その指標の算出に使う項目） */
const METRIC_COLUMNS: Record<RankingGameMetric, readonly BreakdownColumnKey[]> = {
  batting_avg: ["at_bats", "hits"],
  home_runs: ["home_runs"],
  rbis: ["rbis"],
  stolen_bases: ["stolen_bases"],
  ops: ["at_bats", "hits", "doubles", "triples", "home_runs", "walks"],
};

interface RankingBreakdownCardProps {
  /** ランキングで選手をタップしたときのスクロール先 */
  ref?: Ref<HTMLDivElement>;
  playerName: string;
  metric: RankingGameMetric;
  breakdown: RankingBreakdown;
  /** 集計条件の表示（例: "通算・すべて"） */
  conditionLabel: string;
}

/**
 * ランキングで選んだ選手の成績の内訳（F-RANK-001）
 * 現在の期間・試合種別で集計に使った試合を新しい順に並べ、最後に合計行を出す。
 * 合計行の値はランキングと同じ集計（buildPlayerBreakdown）から出るため、ランキングの値と一致する。
 */
export function RankingBreakdownCard({
  ref,
  playerName,
  metric,
  breakdown,
  conditionLabel,
}: RankingBreakdownCardProps) {
  const titleId = useId();
  const config = METRIC_CONFIG[metric];
  const columns = METRIC_COLUMNS[metric];
  const { rows, totals, value } = breakdown;

  return (
    // モバイルの固定ヘッダー（バナー h-20 = 80px + ユーザー名・役割の行 約28px = 約108px）の下に
    // カード上端が隠れないよう 8rem（128px）空けてスクロールする。lg 以上は固定ヘッダーがないため小さくする
    <div ref={ref} className="scroll-mt-32 lg:scroll-mt-4">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle id={titleId} className="text-sm">
            {playerName}さんの成績の内訳
          </CardTitle>
          <p className="mt-0.5 text-xs text-gray-500">
            {conditionLabel}の{rows.length}試合
          </p>
        </CardHeader>
        <CardContent className="px-0 pb-2">
          {/* スマホ幅で列が収まらない場合はカード内で横スクロール（キーボードでもスクロールできるようフォーカス可能にする） */}
          <div
            role="region"
            aria-labelledby={titleId}
            tabIndex={0}
            className="overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-green-600"
          >
            <table className="w-full whitespace-nowrap text-xs">
              <thead>
                <tr className="border-b border-gray-200">
                  <th scope="col" className="px-3 py-1.5 text-left font-medium text-gray-500">
                    試合日
                  </th>
                  <th scope="col" className="px-3 py-1.5 text-left font-medium text-gray-500">
                    種別
                  </th>
                  <th scope="col" className="px-3 py-1.5 text-left font-medium text-gray-500">
                    対戦相手
                  </th>
                  {columns.map((key) => (
                    <th
                      key={key}
                      scope="col"
                      className="px-3 py-1.5 text-right font-medium text-gray-500"
                    >
                      {COLUMN_LABELS[key]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const dateLabel = formatJstDateSlash(row.games.game_date);
                  return (
                    <tr key={row.id} className="border-b border-gray-50">
                      <td className="px-1">
                        <Link
                          href={`/games/${row.game_id}`}
                          aria-label={`${dateLabel} ${row.games.opponent_name}戦の試合詳細`}
                          className="flex min-h-[44px] items-center px-2 font-medium text-green-700 underline underline-offset-2 hover:text-green-800"
                        >
                          {dateLabel}
                        </Link>
                      </td>
                      {/* 長い大会名・チーム名で数値の列が遠くへ押し出されないよう、幅の上限で折り返す */}
                      <td className="px-3 py-2 text-gray-600">
                        {/* 種別は試合種別の絞り込みと同じ games.game_type から出し、大会名があれば 2 行目に小さく添える */}
                        <span className="block w-max max-w-[10rem] whitespace-normal">
                          {getGameTypeLabel(row.games.game_type)}
                        </span>
                        {row.games.tournament_name && (
                          <span className="mt-0.5 block w-max max-w-[10rem] whitespace-normal text-[10px] leading-tight text-gray-500">
                            {row.games.tournament_name}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-gray-900">
                        <span className="block w-max max-w-[10rem] whitespace-normal">
                          {row.games.opponent_name}
                        </span>
                      </td>
                      {columns.map((key) => (
                        <td key={key} className="px-3 py-2 text-right tabular-nums text-gray-900">
                          {row[key]}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-gray-50 font-bold text-gray-900">
                  <th scope="row" colSpan={3} className="px-3 py-2 text-left">
                    合計
                    {/* 打率・OPS は合計から算出した値（ランキングと同じ表示形式）も示す */}
                    {isRateMetric(metric) && value !== null && (
                      <span className="ml-2 text-green-700">
                        {config.label} {config.format(value)}
                      </span>
                    )}
                  </th>
                  {columns.map((key) => (
                    <td key={key} className="px-3 py-2 text-right tabular-nums">
                      {totals[key]}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
