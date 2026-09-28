"use client";

import dynamic from "next/dynamic";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { FITNESS_FIELDS } from "@/lib/utils/fitness-fields";
import { buildFitnessChartPoints } from "@/lib/utils/fitness-records";
import type { PlayerFitnessRecord } from "@/types";

const StatsLineChart = dynamic(
  () => import("@/components/features/charts/LineChart").then((m) => ({ default: m.StatsLineChart })),
  { ssr: false, loading: () => <div className="h-[180px] animate-pulse rounded-lg bg-gray-100" /> }
);

interface FitnessTrendChartsProps {
  records: PlayerFitnessRecord[];
}

/**
 * 体力測定の推移グラフ（FITNESS_FIELDS の順に種目ごと1枚）。
 * 値が1件もない種目は出さない。色・Y 軸ラベルは FITNESS_FIELDS の定義を使う。
 */
export function FitnessTrendCharts({ records }: FitnessTrendChartsProps) {
  return (
    <>
      {FITNESS_FIELDS.map((field) => {
        const points = buildFitnessChartPoints(records, field);
        if (points.length === 0) return null;
        return (
          <Card key={field.key}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">{field.label} 推移</CardTitle>
            </CardHeader>
            <CardContent>
              <StatsLineChart
                data={points.map((p) => ({ label: p.label, value: p.value }))}
                xAxisKey="label"
                datasets={[
                  {
                    dataKey: "value",
                    label: `${field.label}(${field.unit})`,
                    color: field.chartColor,
                  },
                ]}
                height={180}
                yAxisLabel={field.yAxisLabel}
              />
            </CardContent>
          </Card>
        );
      })}
    </>
  );
}
