"use client";

import Link from "next/link";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import {
  formatMeasuredAt,
  pickLatestRecord,
  toMeasuredNumber,
} from "@/lib/utils/fitness-records";
import type { PlayerMeasurement } from "@/types";

interface LatestBodyMeasurementCardProps {
  playerId: string;
  /** 身体測定の記録（RLS で見える範囲）。null は取得中 */
  records: PlayerMeasurement[] | null;
  /** 取得に失敗したときのメッセージ */
  error: string | null;
}

/** 成長ダッシュボードの「身体測定」カード（最新の 1 件の身長・体重） */
export function LatestBodyMeasurementCard({
  playerId,
  records,
  error,
}: LatestBodyMeasurementCardProps) {
  const latest = records ? pickLatestRecord(records) : null;
  const items = latest
    ? [
        { key: "height", label: "身長", unit: "cm", value: toMeasuredNumber(latest.height_cm) },
        { key: "weight", label: "体重", unit: "kg", value: toMeasuredNumber(latest.weight_kg) },
      ]
    : [];

  return (
    <Card>
      <CardHeader className="flex items-baseline justify-between gap-2 pb-2">
        <CardTitle className="text-sm">身体測定</CardTitle>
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
          <div className="grid grid-cols-2 gap-2" aria-busy="true" aria-label="身体測定を読み込み中">
            {[0, 1].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-lg bg-gray-100" />
            ))}
          </div>
        ) : !latest ? (
          <p className="py-2 text-sm text-gray-500">まだ記録がありません</p>
        ) : (
          <dl className="grid grid-cols-2 gap-2 text-center">
            {items.map((item) => (
              <div key={item.key} className="rounded-lg bg-gray-50 p-2">
                <dt className="text-[10px] text-gray-500">{item.label}</dt>
                <dd className="text-lg font-bold text-gray-900">
                  {item.value == null ? (
                    "-"
                  ) : (
                    <>
                      {item.value}
                      <span className="ml-0.5 text-xs font-normal text-gray-500">
                        {item.unit}
                      </span>
                    </>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </CardContent>
      <div className="flex justify-end border-t border-gray-100 px-4">
        <Link
          href={`/players/${playerId}/measurements`}
          className="flex min-h-[44px] items-center px-1 text-xs font-medium text-green-700"
        >
          記録を見る
        </Link>
      </div>
    </Card>
  );
}
