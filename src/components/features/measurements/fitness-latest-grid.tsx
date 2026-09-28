import type { FitnessLatestValue, FitnessTrend } from "@/lib/utils/fitness-records";
import { formatFitnessValue } from "@/lib/utils/fitness-records";

interface FitnessLatestGridProps {
  /** getFitnessLatestValues の結果（FITNESS_FIELDS の定義順・7種目） */
  values: FitnessLatestValue[];
}

/** 差分の色（良くなった: 緑、下がった: 赤、変化なし: 灰） */
const TREND_CLASS: Record<FitnessTrend, string> = {
  better: "text-green-600",
  worse: "text-red-600",
  same: "text-gray-500",
};

/**
 * 体力測定の最新結果（横4列 × 2行のコンパクトなカード）。
 * 1枚に種目名・値・単位・前回との差分を入れる。値のない種目は「-」。
 */
export function FitnessLatestGrid({ values }: FitnessLatestGridProps) {
  return (
    <div className="grid grid-cols-4 gap-1">
      {values.map(({ field, value, diffText, trend }) => (
        <div
          key={field.key}
          className="min-w-0 rounded-lg border border-gray-200 bg-white px-0.5 py-1.5 text-center"
        >
          <div className="whitespace-nowrap text-[10px] leading-tight text-gray-500">
            {field.label}
          </div>
          <div className="mt-0.5 whitespace-nowrap text-sm leading-tight font-bold text-gray-900">
            {value != null ? formatFitnessValue(field, value) : "-"}
            {value != null && (
              <span className="ml-px text-[10px] font-normal text-gray-500">{field.unit}</span>
            )}
          </div>
          <div
            className={`mt-0.5 min-h-[14px] whitespace-nowrap text-[10px] leading-tight font-medium ${
              trend ? TREND_CLASS[trend] : ""
            }`}
          >
            {diffText}
          </div>
        </div>
      ))}
    </div>
  );
}
