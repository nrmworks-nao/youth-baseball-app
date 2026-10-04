import type { PlayerFitnessRecord } from "@/types";
import {
  FITNESS_FIELDS,
  type FitnessFieldDef,
} from "@/lib/utils/fitness-fields";

/** 測定記録の並び替えに使う列（身体測定・体力測定で共通） */
interface ChronologicalRecord {
  id: string;
  measured_at: string;
  created_at: string;
}

/**
 * 測定記録を古い順に並べる比較関数。
 * 測定日の昇順 → 同じ日なら登録日時の昇順 → さらに id の昇順（順序を必ず一意に決める）。
 * クエリ側の order と同じ順序。
 */
export function compareRecordsChronologically(
  a: ChronologicalRecord,
  b: ChronologicalRecord
): number {
  if (a.measured_at !== b.measured_at) return a.measured_at < b.measured_at ? -1 : 1;
  if (a.created_at !== b.created_at) return a.created_at < b.created_at ? -1 : 1;
  if (a.id !== b.id) return a.id < b.id ? -1 : 1;
  return 0;
}

/**
 * 最新の測定記録（測定日が最も新しい 1 件）を返す。記録がなければ null。
 * 同じ測定日が複数あるときは compareRecordsChronologically の順で最後（登録日時が新しい方）。
 * 身体測定・体力測定で共通（成長ダッシュボードの最新結果カード用）。
 */
export function pickLatestRecord<T extends ChronologicalRecord>(records: readonly T[]): T | null {
  let latest: T | null = null;
  for (const record of records) {
    if (latest === null || compareRecordsChronologically(record, latest) > 0) latest = record;
  }
  return latest;
}

/** 測定日（YYYY-MM-DD）を「2026/4/1」の形にする（同じ月の複数回を区別できるよう日まで出す） */
export function formatMeasuredAt(measuredAt: string): string {
  const [year, month, day] = measuredAt.slice(0, 10).split("-");
  if (!year || !month || !day) return measuredAt;
  return `${year}/${Number(month)}/${Number(day)}`;
}

/** 前回との比較結果（良くなった / 下がった / 変化なし） */
export type FitnessTrend = "better" | "worse" | "same";

/** 最新結果のカード1枚分 */
export interface FitnessLatestValue {
  field: FitnessFieldDef;
  /** その種目で最新の「値がある記録」の値。値のある記録がなければ null */
  value: number | null;
  /** 差分（実際の増減。表示桁で丸めた値）。比べる記録がなければ null */
  diff: number | null;
  /** 差分の表示文字列（例: 「-0.50秒」「+4.0m」「±0回」）。比べる記録がなければ null */
  diffText: string | null;
  trend: FitnessTrend | null;
}

/** 数値の小数部の桁数（表示で情報を落とさないため。最大 2 桁） */
function fractionDigits(value: number): number {
  const text = String(value);
  const dot = text.indexOf(".");
  if (dot === -1) return 0;
  return Math.min(text.length - dot - 1, 2);
}

/**
 * 測定値を数値として取り出す（null / 未定義 / 空文字 / 数値として読めないものは null）。
 * 成長ダッシュボードの最新結果カード（身体測定・体力測定の得点換算）で使う。
 */
export function toMeasuredNumber(raw: unknown): number | null {
  if (raw == null || raw === "") return null;
  const value = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(value) ? value : null;
}

/** 記録の値を数値として取り出す（null / 未定義 / 数値でないものは null） */
function readValue(record: PlayerFitnessRecord, field: FitnessFieldDef): number | null {
  const raw: unknown = record[field.key];
  if (raw == null) return null;
  const value = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(value) ? value : null;
}

/** 種目の値の表示（整数の種目は整数で出す） */
export function formatFitnessValue(field: FitnessFieldDef, value: number): string {
  return field.integer ? String(Math.round(value)) : String(value);
}

/**
 * 差分の表示文字列を作る。
 * 増えたら「+」、減ったら「-」、変化なしは「±」を付け、単位を添える。
 */
export function formatFitnessDiff(
  field: FitnessFieldDef,
  diff: number,
  decimals: number
): string {
  const abs = Math.abs(diff).toFixed(decimals);
  const sign = diff > 0 ? "+" : diff < 0 ? "-" : "±";
  return `${sign}${abs}${field.unit}`;
}

/**
 * 体力測定の最新結果を種目ごとに求める（FITNESS_FIELDS の定義順）。
 *
 * - 値: その種目の値がある記録のうち、日付順で最も新しいものの値
 * - 差分: その記録より日付順でひとつ前の、同じ種目の値がある記録との差（新しい値 - 古い値）
 *   値が抜けている記録は飛ばす。比べる記録がなければ差分は出さない。
 * - 良し悪し: 種目の betterDirection で判定（50m走は小さいほど良い）
 * - 並び順: 測定日 → 登録日時 → id の昇順（compareRecordsChronologically）
 */
export function getFitnessLatestValues(
  records: readonly PlayerFitnessRecord[]
): FitnessLatestValue[] {
  const sorted = [...records].sort(compareRecordsChronologically);

  return FITNESS_FIELDS.map((field): FitnessLatestValue => {
    const values: number[] = [];
    for (const record of sorted) {
      const value = readValue(record, field);
      if (value != null) values.push(value);
    }

    const latest = values.length > 0 ? values[values.length - 1] : null;
    const prev = values.length > 1 ? values[values.length - 2] : null;
    if (latest == null || prev == null) {
      return { field, value: latest, diff: null, diffText: null, trend: null };
    }

    const decimals = Math.max(field.decimals, fractionDigits(latest), fractionDigits(prev));
    // 浮動小数点の誤差（例: 25.3 - 21.1 = 4.199…）を表示桁で丸める。-0 は 0 にそろえる
    const diff = Number((latest - prev).toFixed(decimals)) || 0;

    let trend: FitnessTrend = "same";
    if (diff !== 0) {
      const increased = diff > 0;
      trend = increased === (field.betterDirection === "higher") ? "better" : "worse";
    }

    return {
      field,
      value: latest,
      diff,
      diffText: formatFitnessDiff(field, diff, decimals),
      trend,
    };
  });
}

/** 推移グラフの1点 */
export interface FitnessChartPoint {
  /** 横軸の表示（日まで出す） */
  label: string;
  value: number;
}

/**
 * 種目ごとの推移グラフのデータ（値がある記録だけを古い順に並べる）。
 * 値が1件もない種目は空配列になる（画面ではグラフを出さない）。
 */
export function buildFitnessChartPoints(
  records: readonly PlayerFitnessRecord[],
  field: FitnessFieldDef
): FitnessChartPoint[] {
  const points: FitnessChartPoint[] = [];
  for (const record of [...records].sort(compareRecordsChronologically)) {
    const value = readValue(record, field);
    if (value == null) continue;
    points.push({ label: formatMeasuredAt(record.measured_at), value });
  }
  return points;
}
