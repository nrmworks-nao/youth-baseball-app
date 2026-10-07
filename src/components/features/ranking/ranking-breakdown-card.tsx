"use client";

import { useId } from "react";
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

/** スマホ幅で列が多い（OPS など）ときの短い見出し。2 文字以下の見出しはそのまま */
const SHORT_COLUMN_LABELS: Partial<Record<BreakdownColumnKey, string>> = {
  doubles: "二",
  triples: "三",
  home_runs: "本",
  walks: "四",
};

/** 見出しを短くする列数（これより多いとスマホ幅で列が収まりにくい） */
const SHORT_LABEL_MIN_COLUMNS = 3;

/** 指標ごとに内訳へ出す列（その指標の算出に使う項目） */
const METRIC_COLUMNS: Record<RankingGameMetric, readonly BreakdownColumnKey[]> = {
  batting_avg: ["at_bats", "hits"],
  home_runs: ["home_runs"],
  rbis: ["rbis"],
  stolen_bases: ["stolen_bases"],
  ops: ["at_bats", "hits", "doubles", "triples", "home_runs", "walks"],
};

interface RankingBreakdownCardProps {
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
  playerName,
  metric,
  breakdown,
  conditionLabel,
}: RankingBreakdownCardProps) {
  const titleId = useId();
  const config = METRIC_CONFIG[metric];
  const columns = METRIC_COLUMNS[metric];
  const { rows, totals, value } = breakdown;
  const useShortLabels = columns.length >= SHORT_LABEL_MIN_COLUMNS;
  // 打率・OPS は合計から算出した値（ランキングと同じ表示形式）も合計行に示す
  const totalValueLabel =
    isRateMetric(metric) && value !== null ? `${config.label} ${config.format(value)}` : null;

  return (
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
        {/*
          スマホ幅（sm 未満）は 1 試合を 2 行（日付・対戦相手 / 種別・大会名）の 1 列にまとめ、数値の列を右にそろえて
          横スクロールなしで収める。広い画面は試合日・種別・対戦相手の列に分けた表。
          万一収まらない場合に備えてカード内の横スクロールは残す（キーボードでもスクロールできるようフォーカス可能にする）
        */}
        <div
          role="region"
          aria-labelledby={titleId}
          tabIndex={0}
          className="overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-green-600"
        >
          <table className="w-full text-xs sm:whitespace-nowrap">
            <thead>
              <tr className="border-b border-gray-200">
                <th
                  scope="col"
                  className="px-3 py-1.5 text-left font-medium text-gray-500 sm:hidden"
                >
                  試合
                </th>
                <th
                  scope="col"
                  className="hidden px-3 py-1.5 text-left font-medium text-gray-500 sm:table-cell"
                >
                  試合日
                </th>
                <th
                  scope="col"
                  className="hidden px-3 py-1.5 text-left font-medium text-gray-500 sm:table-cell"
                >
                  種別
                </th>
                <th
                  scope="col"
                  className="hidden px-3 py-1.5 text-left font-medium text-gray-500 sm:table-cell"
                >
                  対戦相手
                </th>
                {columns.map((key) => {
                  const shortLabel = useShortLabels ? SHORT_COLUMN_LABELS[key] : undefined;
                  return (
                    <th
                      key={key}
                      scope="col"
                      className="whitespace-nowrap px-1.5 py-1.5 text-right font-medium text-gray-500 last:pr-3 sm:px-3"
                    >
                      {shortLabel ? (
                        <>
                          <abbr title={COLUMN_LABELS[key]} className="no-underline sm:hidden">
                            {shortLabel}
                          </abbr>
                          <span className="hidden sm:inline">{COLUMN_LABELS[key]}</span>
                        </>
                      ) : (
                        COLUMN_LABELS[key]
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const dateLabel = formatJstDateSlash(row.games.game_date);
                // スマホ幅は年を省いた "MM/DD"
                const shortDateLabel = dateLabel.slice(5);
                const gameTypeLabel = getGameTypeLabel(row.games.game_type);
                const linkLabel = `${dateLabel} ${row.games.opponent_name}戦の試合詳細`;
                return (
                  <tr key={row.id} className="border-b border-gray-50">
                    {/* スマホ幅: 1 行目に試合日（リンク）と対戦相手、2 行目に種別・大会名を小さく */}
                    <td className="py-1.5 pl-1 pr-1.5 align-middle sm:hidden">
                      <div className="flex items-baseline gap-1.5">
                        <Link
                          href={`/games/${row.game_id}`}
                          aria-label={linkLabel}
                          className="-my-1.5 flex min-h-[44px] shrink-0 items-center px-2 font-medium tabular-nums text-green-700 underline underline-offset-2 hover:text-green-800"
                        >
                          {shortDateLabel}
                        </Link>
                        <span className="min-w-0 text-gray-900 [overflow-wrap:anywhere]">
                          {row.games.opponent_name}
                        </span>
                      </div>
                      <p className="px-2 text-[10px] leading-tight text-gray-500 [overflow-wrap:anywhere]">
                        {gameTypeLabel}
                        {row.games.tournament_name && `・${row.games.tournament_name}`}
                      </p>
                    </td>
                    <td className="hidden px-1 sm:table-cell">
                      <Link
                        href={`/games/${row.game_id}`}
                        aria-label={linkLabel}
                        className="flex min-h-[44px] items-center px-2 font-medium text-green-700 underline underline-offset-2 hover:text-green-800"
                      >
                        {dateLabel}
                      </Link>
                    </td>
                    {/* 長い大会名・チーム名で数値の列が遠くへ押し出されないよう、幅の上限で折り返す */}
                    <td className="hidden px-3 py-2 text-gray-600 sm:table-cell">
                      {/* 種別は試合種別の絞り込みと同じ games.game_type から出し、大会名があれば 2 行目に小さく添える */}
                      <span className="block w-max max-w-[10rem] whitespace-normal">
                        {gameTypeLabel}
                      </span>
                      {row.games.tournament_name && (
                        <span className="mt-0.5 block w-max max-w-[10rem] whitespace-normal text-[10px] leading-tight text-gray-500">
                          {row.games.tournament_name}
                        </span>
                      )}
                    </td>
                    <td className="hidden px-3 py-2 text-gray-900 sm:table-cell">
                      <span className="block w-max max-w-[10rem] whitespace-normal">
                        {row.games.opponent_name}
                      </span>
                    </td>
                    {columns.map((key) => (
                      <td
                        key={key}
                        className="whitespace-nowrap px-1.5 py-2 text-right align-middle tabular-nums text-gray-900 last:pr-3 sm:px-3"
                      >
                        {row[key]}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-gray-50 font-bold text-gray-900">
                {/* colSpan は画面幅で変えられないため、スマホ幅（1 列）と広い画面（3 列）で見出しセルを分ける */}
                <th scope="row" className="px-3 py-2 text-left sm:hidden">
                  合計
                  {totalValueLabel && (
                    <span className="ml-2 inline-block whitespace-nowrap text-green-700">
                      {totalValueLabel}
                    </span>
                  )}
                </th>
                <th scope="row" colSpan={3} className="hidden px-3 py-2 text-left sm:table-cell">
                  合計
                  {totalValueLabel && <span className="ml-2 text-green-700">{totalValueLabel}</span>}
                </th>
                {columns.map((key) => (
                  <td
                    key={key}
                    className="whitespace-nowrap px-1.5 py-2 text-right tabular-nums last:pr-3 sm:px-3"
                  >
                    {totals[key]}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
