import type { RankingMetric } from "@/types";

/**
 * ランキング指標の表示設定
 * ランキングページと設定画面（非表示設定）で共用する
 */
export const METRIC_CONFIG: Record<
  RankingMetric,
  { label: string; unit: string; format: (v: number) => string }
> = {
  batting_avg: {
    label: "打率",
    unit: "",
    format: (v) => v.toFixed(3),
  },
  home_runs: {
    label: "本塁打",
    unit: "本",
    format: (v) => String(v),
  },
  rbis: {
    label: "打点",
    unit: "点",
    format: (v) => String(v),
  },
  stolen_bases: {
    label: "盗塁",
    unit: "個",
    format: (v) => String(v),
  },
  ops: {
    label: "OPS",
    unit: "",
    format: (v) => v.toFixed(3),
  },
  throw_distance: {
    label: "遠投",
    unit: "m",
    format: (v) => v.toFixed(1),
  },
  sprint_50m: {
    label: "50m走",
    unit: "秒",
    format: (v) => v.toFixed(2),
  },
};

/** 全指標キーの一覧 */
export const RANKING_METRIC_KEYS = Object.keys(METRIC_CONFIG) as RankingMetric[];

/** チームのランキング設定から表示可能な指標キーを返す */
export function getVisibleMetrics(
  rankingConfig?: { hidden_metrics?: string[] } | null
): RankingMetric[] {
  const hidden = new Set(rankingConfig?.hidden_metrics ?? []);
  return RANKING_METRIC_KEYS.filter((key) => !hidden.has(key));
}
