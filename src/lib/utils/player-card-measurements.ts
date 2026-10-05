import type { PlayerFitnessRecord, PlayerMeasurement } from "@/types";
import { FITNESS_FIELDS, type FitnessFieldKey } from "@/lib/utils/fitness-fields";
import { compareRecordsChronologically, formatFitnessValue } from "@/lib/utils/fitness-records";

/** 測定記録の並び替えに使う列（compareRecordsChronologically と同じ） */
interface ChronologicalRecord {
  id: string;
  measured_at: string;
  created_at: string;
}

/** マイ選手カードに出す測定結果の1項目 */
export interface PlayerCardMeasurementItem {
  /** 一覧の key（身体測定は height_cm / weight_kg、体力測定は FITNESS_FIELDS の key） */
  key: string;
  label: string;
  /** カードの幅が狭いときに使う短い名前（体力測定は FITNESS_FIELDS の shortLabel） */
  shortLabel: string;
  unit: string;
  /** 最新の「値がある記録」の値。値のある記録がなければ null */
  value: number | null;
  /** 表示用の値（値がなければ「-」。単位は含めない） */
  valueText: string;
}

/**
 * マイ選手カードに出さない体力測定の種目。
 * カードの測定結果は 3列×3行（身長・体重＋7種目）で1画面に収まるよう作っているため、
 * あとから追加したソフトボール投げはカードには出さない（個人の体力測定画面には出る）。
 */
const CARD_EXCLUDED_FITNESS_KEYS: ReadonlySet<FitnessFieldKey> = new Set(["softball_throw"]);

/** 値を数値として取り出す（null / 未定義 / 数値として読めないものは null） */
function toFiniteNumber(raw: unknown): number | null {
  if (raw == null || raw === "") return null;
  const value = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(value) ? value : null;
}

/**
 * 項目ごとに「最新の、値がある記録」の値を選ぶ。
 * 並び順は測定日 → 登録日時 → id（compareRecordsChronologically。測定画面・クエリと同じ）で、
 * 最も新しい記録から順に見て、値がある最初の記録の値を返す。値のある記録がなければ null。
 * 最新の記録でその項目だけ未測定のときは、ひとつ前の値がある記録の値になる。
 */
export function pickLatestValue<T extends ChronologicalRecord>(
  records: readonly T[],
  read: (record: T) => unknown
): number | null {
  const sorted = [...records].sort(compareRecordsChronologically);
  for (let i = sorted.length - 1; i >= 0; i--) {
    const value = toFiniteNumber(read(sorted[i]));
    if (value != null) return value;
  }
  return null;
}

/**
 * マイ選手カードの測定結果（身長・体重 → 体力測定 7 種目を FITNESS_FIELDS の定義順。ソフトボール投げは除く）。
 * 差分や良し悪しは出さない（値だけを並べる）。
 */
export function buildPlayerCardMeasurements(
  bodyRecords: readonly PlayerMeasurement[],
  fitnessRecords: readonly PlayerFitnessRecord[]
): PlayerCardMeasurementItem[] {
  const height = pickLatestValue(bodyRecords, (r) => r.height_cm);
  const weight = pickLatestValue(bodyRecords, (r) => r.weight_kg);

  const items: PlayerCardMeasurementItem[] = [
    {
      key: "height_cm",
      label: "身長",
      shortLabel: "身長",
      unit: "cm",
      value: height,
      valueText: height == null ? "-" : String(height),
    },
    {
      key: "weight_kg",
      label: "体重",
      shortLabel: "体重",
      unit: "kg",
      value: weight,
      valueText: weight == null ? "-" : String(weight),
    },
  ];

  for (const field of FITNESS_FIELDS) {
    if (CARD_EXCLUDED_FITNESS_KEYS.has(field.key)) continue;
    const value = pickLatestValue(fitnessRecords, (r) => r[field.key]);
    items.push({
      key: field.key,
      label: field.label,
      shortLabel: field.shortLabel,
      unit: field.unit,
      value,
      valueText: value == null ? "-" : formatFitnessValue(field, value),
    });
  }

  return items;
}
