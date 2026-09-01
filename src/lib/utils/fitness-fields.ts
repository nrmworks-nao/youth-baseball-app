import type { PlayerFitnessRecord } from "@/types";

/**
 * 体力測定の種目定義（player_fitness_records の数値カラムと1対1対応）。
 * 単一選手の入力画面（players/[playerId]/fitness）と
 * 一括入力画面（kids/fitness/bulk-entry）で共用する。
 */
export interface FitnessFieldDef {
  key: FitnessFieldKey;
  label: string;
  unit: string;
  /** input[type=number] の step。小数入力の可否もこれで表す */
  step: string;
  /** 入力例（placeholder 表示用） */
  example: string;
}

export const FITNESS_FIELDS = [
  { key: "sprint_50m", label: "50m走", unit: "秒", step: "0.01", example: "8.5" },
  { key: "throw_distance", label: "遠投", unit: "m", step: "0.1", example: "25" },
  { key: "standing_jump", label: "立ち幅跳び", unit: "cm", step: "1", example: "150" },
  { key: "sit_ups", label: "上体起こし", unit: "回", step: "1", example: "20" },
  { key: "shuttle_run", label: "シャトルラン", unit: "回", step: "1", example: "40" },
  { key: "flexibility", label: "長座体前屈", unit: "cm", step: "0.1", example: "35" },
  { key: "grip_strength", label: "握力", unit: "kg", step: "0.1", example: "22" },
] as const satisfies readonly {
  key: keyof PlayerFitnessRecord;
  label: string;
  unit: string;
  step: string;
  example: string;
}[];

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
