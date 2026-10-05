import type { PlayerFitnessRecord } from "@/types";

/** 値が大きいほど良い（higher）か、小さいほど良い（lower）か */
export type FitnessBetterDirection = "higher" | "lower";

/**
 * 体力測定の種目定義（player_fitness_records の数値カラムと1対1対応）。
 * 単一選手の画面（players/[playerId]/fitness）・一括入力画面（kids/fitness/bulk-entry）・
 * 一括入力 API・記録一覧（kids/fitness）で共用する。並び順はこの配列の順。
 */
interface FitnessFieldBase {
  label: string;
  /** 履歴の表の列見出し用の短い名前 */
  shortLabel: string;
  unit: string;
  /** input[type=number] の step。小数入力の可否もこれで表す */
  step: string;
  /** 差分の表示に使う小数の桁数（step と一致させる） */
  decimals: number;
  /** 整数のみ受け付けるか（回数の種目） */
  integer: boolean;
  /** 入力例（placeholder 表示用） */
  example: string;
  /** 良くなる向き（50m走だけ小さいほど良い） */
  betterDirection: FitnessBetterDirection;
  /** 推移グラフの線の色 */
  chartColor: string;
  /** 推移グラフの Y 軸ラベル */
  yAxisLabel: string;
}

export interface FitnessFieldDef extends FitnessFieldBase {
  key: FitnessFieldKey;
}

export const FITNESS_FIELDS = [
  {
    key: "sprint_50m",
    label: "50m走",
    shortLabel: "50m",
    unit: "秒",
    step: "0.01",
    decimals: 2,
    integer: false,
    example: "8.5",
    betterDirection: "lower",
    chartColor: "#dc2626",
    yAxisLabel: "秒",
  },
  {
    key: "throw_distance",
    label: "遠投",
    shortLabel: "遠投",
    unit: "m",
    step: "0.1",
    decimals: 1,
    integer: false,
    example: "25",
    betterDirection: "higher",
    chartColor: "#16a34a",
    yAxisLabel: "m",
  },
  {
    key: "softball_throw",
    label: "ソフトボール投げ",
    shortLabel: "ソフト投げ",
    unit: "m",
    step: "0.1",
    decimals: 1,
    integer: false,
    example: "20",
    betterDirection: "higher",
    chartColor: "#ea580c",
    yAxisLabel: "m",
  },
  {
    key: "standing_jump",
    label: "立ち幅跳び",
    shortLabel: "幅跳",
    unit: "cm",
    step: "1",
    decimals: 0,
    integer: false,
    example: "150",
    betterDirection: "higher",
    chartColor: "#2563eb",
    yAxisLabel: "cm",
  },
  {
    key: "sit_ups",
    label: "上体起こし",
    shortLabel: "起こし",
    unit: "回",
    step: "1",
    decimals: 0,
    integer: true,
    example: "20",
    betterDirection: "higher",
    chartColor: "#f59e0b",
    yAxisLabel: "回",
  },
  {
    key: "shuttle_run",
    label: "シャトルラン",
    shortLabel: "シャトル",
    unit: "回",
    step: "1",
    decimals: 0,
    integer: true,
    example: "40",
    betterDirection: "higher",
    chartColor: "#8b5cf6",
    yAxisLabel: "回",
  },
  {
    key: "flexibility",
    label: "長座体前屈",
    shortLabel: "前屈",
    unit: "cm",
    step: "0.1",
    decimals: 1,
    integer: false,
    example: "35",
    betterDirection: "higher",
    chartColor: "#ec4899",
    yAxisLabel: "cm",
  },
  {
    key: "grip_strength",
    label: "握力",
    shortLabel: "握力",
    unit: "kg",
    step: "0.1",
    decimals: 1,
    integer: false,
    example: "22",
    betterDirection: "higher",
    chartColor: "#0891b2",
    yAxisLabel: "kg",
  },
] as const satisfies readonly (FitnessFieldBase & {
  key: keyof PlayerFitnessRecord;
})[];

export type FitnessFieldKey = (typeof FITNESS_FIELDS)[number]["key"];

export const FITNESS_FIELD_KEYS: readonly FitnessFieldKey[] = FITNESS_FIELDS.map(
  (f) => f.key
);

export function isFitnessFieldKey(value: string): value is FitnessFieldKey {
  return (FITNESS_FIELD_KEYS as readonly string[]).includes(value);
}

export function getFitnessField(key: FitnessFieldKey): FitnessFieldDef {
  // FITNESS_FIELDS は全 key を網羅しているため必ず見つかる
  return FITNESS_FIELDS.find((f) => f.key === key) as FitnessFieldDef;
}

/**
 * 種目の入力値として妥当か（0 より大きく、整数の種目は整数）。
 * 個人画面のフォーム・一括入力画面・一括入力 API で同じ判定を使う。
 */
export function isValidFitnessValue(field: FitnessFieldDef, value: number): boolean {
  if (!Number.isFinite(value) || value <= 0) return false;
  if (field.integer && !Number.isInteger(value)) return false;
  return true;
}
