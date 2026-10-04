"use client";

import {
  RadarChart as RechartsRadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Radar,
  ResponsiveContainer,
  Tooltip,
} from "recharts";

interface RadarChartProps {
  data: { subject: string; value: number; fullMark?: number }[];
  height?: number;
  color?: string;
  /** 目盛りの最大値（指定すると 0〜maxValue に固定し、目盛りを 6 本（0 と 5 等分）にする。省略時はデータから自動） */
  maxValue?: number;
  /** レーダーの半径（狭い画面で軸ラベルが切れないよう小さくするときに指定する） */
  outerRadius?: string | number;
}

export function StatsRadarChart({
  data,
  height = 300,
  color = "#16a34a",
  maxValue,
  outerRadius = "70%",
}: RadarChartProps) {
  if (data.length === 0) {
    return (
      <div className="flex items-center justify-center py-12 text-sm text-gray-400">
        データがありません
      </div>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={height}>
      <RechartsRadarChart cx="50%" cy="50%" outerRadius={outerRadius} data={data}>
        <PolarGrid stroke="#e5e7eb" />
        <PolarAngleAxis
          dataKey="subject"
          tick={{ fontSize: 11, fill: "#374151" }}
        />
        <PolarRadiusAxis
          tick={{ fontSize: 10, fill: "#9ca3af" }}
          axisLine={false}
          {...(maxValue !== undefined
            ? { domain: [0, maxValue] as [number, number], tickCount: 6 }
            : {})}
        />
        <Radar
          dataKey="value"
          stroke={color}
          fill={color}
          fillOpacity={0.25}
          strokeWidth={2}
        />
        <Tooltip
          contentStyle={{
            fontSize: 12,
            borderRadius: 8,
            border: "1px solid #e5e7eb",
          }}
        />
      </RechartsRadarChart>
    </ResponsiveContainer>
  );
}
