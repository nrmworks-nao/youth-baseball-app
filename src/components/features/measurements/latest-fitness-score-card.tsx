"use client";

import Link from "next/link";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { StatsRadarChart } from "@/components/features/charts";
import { formatMeasuredAt, pickLatestRecord } from "@/lib/utils/fitness-records";
import {
  FITNESS_RADAR_MIN_AXES,
  FITNESS_SCORE_MAX,
  FITNESS_SCORE_SOURCE_NOTE,
  getFitnessRadarData,
  getFitnessScoreRows,
} from "@/lib/utils/fitness-score";
import type { PlayerFitnessRecord, PlayerSex } from "@/types";

interface LatestFitnessScoreCardProps {
  playerId: string;
  /** 選手の性別（未登録は null）。新体力テストの得点表は男女で異なる */
  sex: PlayerSex | null;
  /** 体力測定の記録。null は取得中 */
  records: PlayerFitnessRecord[] | null;
  /** 取得に失敗したときのメッセージ */
  error: string | null;
}

/**
 * 成長ダッシュボードの「体力測定」カード（最新の 1 件）。
 * 性別が登録済みで得点を出せる種目が 3 つ以上あれば、新体力テストの得点（10 点満点）のレーダーチャートを出す。
 * 性別が未登録なら記録だけを並べ、性別の登録を案内する。ソフトボール投げも得点化する（立ち幅跳びの次）。遠投は新体力テストの種目ではないため記録のみ。
 */
export function LatestFitnessScoreCard({
  playerId,
  sex,
  records,
  error,
}: LatestFitnessScoreCardProps) {
  const latest = records ? pickLatestRecord(records) : null;
  const rows = latest ? getFitnessScoreRows(latest, sex) : [];
  const radarData = latest && sex ? getFitnessRadarData(latest, sex) : [];
  const showRadar = radarData.length >= FITNESS_RADAR_MIN_AXES;
  const hasScore = rows.some((row) => row.score !== null);

  return (
    <Card>
      <CardHeader className="flex items-baseline justify-between gap-2 pb-2">
        <CardTitle className="text-sm">体力測定</CardTitle>
        {latest && (
          <span className="text-[11px] text-gray-500">
            {formatMeasuredAt(latest.measured_at)} 測定
          </span>
        )}
      </CardHeader>
      <CardContent className="pt-0 pb-2">
        {error ? (
          <p className="py-2 text-sm text-red-600">{error}</p>
        ) : records === null ? (
          <div className="space-y-2" aria-busy="true" aria-label="体力測定を読み込み中">
            <div className="mx-auto h-48 w-48 animate-pulse rounded-full bg-gray-100" />
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-6 animate-pulse rounded bg-gray-100" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <p className="py-2 text-sm text-gray-500">まだ記録がありません</p>
        ) : (
          <div className="space-y-2">
            {showRadar && (
              <StatsRadarChart
                data={radarData}
                height={240}
                maxValue={FITNESS_SCORE_MAX}
                outerRadius="54%"
              />
            )}
            <ul className="divide-y divide-gray-100">
              {rows.map((row) => (
                <li
                  key={row.field.key}
                  className="flex items-center justify-between gap-2 py-1.5 text-sm"
                >
                  <span className="text-gray-600">{row.field.label}</span>
                  <span className="flex items-baseline gap-3">
                    <span className="font-medium text-gray-900">
                      {row.valueText}
                      <span className="ml-0.5 text-xs font-normal text-gray-500">
                        {row.field.unit}
                      </span>
                    </span>
                    {sex && (
                      <span className="w-10 text-right font-bold text-green-700">
                        {row.score !== null ? `${row.score}点` : ""}
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            {!sex && (
              <p className="rounded-lg bg-green-50 p-3 text-xs text-green-800">
                性別を登録すると、新体力テストの得点でレーダーチャートを表示できます
              </p>
            )}
            {sex && hasScore && (
              <p className="text-[10px] text-gray-500">{FITNESS_SCORE_SOURCE_NOTE}</p>
            )}
          </div>
        )}
      </CardContent>
      <div className="flex justify-end border-t border-gray-100 px-4">
        <Link
          href={`/players/${playerId}/fitness`}
          className="flex min-h-[44px] items-center px-1 text-xs font-medium text-green-700"
        >
          記録を見る
        </Link>
      </div>
    </Card>
  );
}
