import type { RankingMetric } from "@/types";

/**
 * ランキング指標の表示設定
 * ランキングページと設定画面（非表示設定）で共用する
 */
export const METRIC_CONFIG: Record<
  RankingMetric,
  { label: string; unit: string; format: (v: number) => string; description: string }
> = {
  batting_avg: {
    label: "打率",
    unit: "",
    format: (v) => v.toFixed(3),
    description: "安打数 ÷ 打数。打者がヒットを打つ確率を表します。",
  },
  home_runs: {
    label: "本塁打",
    unit: "本",
    format: (v) => String(v),
    description: "ホームランの本数。",
  },
  rbis: {
    label: "打点",
    unit: "点",
    format: (v) => String(v),
    description: "自分の打撃で得点させた数。",
  },
  stolen_bases: {
    label: "盗塁",
    unit: "個",
    format: (v) => String(v),
    description: "盗塁に成功した回数。",
  },
  ops: {
    label: "OPS",
    unit: "",
    format: (v) => v.toFixed(3),
    description:
      "出塁率＋長打率。塁に出る力と長打力を合わせた打者の総合指標です。.700以上で平均的、.800を超えると好打者とされます。",
  },
  throw_distance: {
    label: "遠投",
    unit: "m",
    format: (v) => v.toFixed(1),
    description: "ボールを投げた距離の記録。",
  },
  softball_throw: {
    label: "ソフトボール投げ",
    unit: "m",
    format: (v) => v.toFixed(1),
    description: "文部科学省 新体力テストのソフトボール投げの記録。",
  },
  sprint_50m: {
    label: "50m走",
    unit: "秒",
    format: (v) => v.toFixed(2),
    description: "50m走のタイム。数値が小さいほど速い。",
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
