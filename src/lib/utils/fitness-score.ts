import type { PlayerFitnessRecord, PlayerSex } from "@/types";
import {
  getFitnessField,
  type FitnessFieldDef,
  type FitnessFieldKey,
} from "@/lib/utils/fitness-fields";
import { formatFitnessValue, toMeasuredNumber } from "@/lib/utils/fitness-records";

/**
 * 文部科学省（スポーツ庁）「新体力テスト実施要項（6歳～11歳対象）」の項目別得点表による 10 点満点の換算。
 * 出典: https://www.mext.go.jp/sports/content/20240301-kensport01-300000765_1.pdf （p.11 項目別得点表）
 *
 * 成長ダッシュボードの体力測定カード（レーダーチャート）で使う。
 * 得点表は男女で異なるため、選手の性別（players.sex）が未登録のときは得点を出さない。
 * 対象は握力・上体起こし・長座体前屈・20mシャトルラン・50m走・立ち幅とび・ソフトボール投げの7種目。
 * 反復横とびは記録項目がないため、遠投（throw_distance）は新体力テストの種目ではない（ソフトボール投げとは別の記録）ため対象外。
 * 総合評価（A〜E。8種目の合計点による段階）は 8種目そろわないため出さない。
 */

/** 得点を出す種目（レーダーチャートの軸の順） */
export type FitnessScoreKey = Extract<
  FitnessFieldKey,
  "grip_strength"
  | "sit_ups"
  | "flexibility"
  | "shuttle_run"
  | "sprint_50m"
  | "standing_jump"
  | "softball_throw"
>;

export const FITNESS_SCORE_KEYS: readonly FitnessScoreKey[] = [
  "grip_strength",
  "sit_ups",
  "flexibility",
  "shuttle_run",
  "sprint_50m",
  "standing_jump",
  "softball_throw",
];

/** 得点を出す種目か（FITNESS_SCORE_KEYS に含まれるか） */
function isFitnessScoreKey(key: FitnessFieldKey): key is FitnessScoreKey {
  return (FITNESS_SCORE_KEYS as readonly FitnessFieldKey[]).includes(key);
}

/** 得点の満点 */
export const FITNESS_SCORE_MAX = 10;

/** レーダーチャートを出すのに必要な、得点を出せる種目の数 */
export const FITNESS_RADAR_MIN_AXES = 3;

/** カードに表示する出典 */
export const FITNESS_SCORE_SOURCE_NOTE =
  "得点は文部科学省 新体力テスト（6〜11歳）の項目別得点表による";

/**
 * 得点表（10 点〜2 点の境界。これに届かない記録は 1 点）。
 * - 50m走以外: 各得点の下限値（記録がこの値以上ならその得点）
 * - 50m走: 各得点の上限値を 0.1 秒単位の整数で持つ（記録がこの値以下ならその得点。例: 80 = 8.0 秒）
 */
type ScoreThresholds = readonly [number, number, number, number, number, number, number, number, number];

const SCORE_TABLES: Record<PlayerSex, Record<FitnessScoreKey, ScoreThresholds>> = {
  male: {
    grip_strength: [26, 23, 20, 17, 14, 11, 9, 7, 5],
    sit_ups: [26, 23, 20, 18, 15, 12, 9, 6, 3],
    flexibility: [49, 43, 38, 34, 30, 27, 23, 19, 15],
    shuttle_run: [80, 69, 57, 45, 33, 23, 15, 10, 8],
    sprint_50m: [80, 84, 88, 93, 99, 106, 114, 122, 130],
    standing_jump: [192, 180, 168, 156, 143, 130, 117, 105, 93],
    softball_throw: [40, 35, 30, 24, 18, 13, 10, 7, 5],
  },
  female: {
    grip_strength: [25, 22, 19, 16, 13, 11, 9, 7, 4],
    sit_ups: [23, 20, 18, 16, 14, 12, 9, 6, 3],
    flexibility: [52, 46, 41, 37, 33, 29, 25, 21, 18],
    shuttle_run: [64, 54, 44, 35, 26, 19, 14, 10, 8],
    sprint_50m: [83, 87, 91, 96, 102, 109, 116, 124, 132],
    standing_jump: [181, 170, 160, 147, 134, 121, 109, 98, 85],
    softball_throw: [25, 21, 17, 14, 11, 8, 6, 5, 4],
  },
};

/**
 * 記録を判定に使う値にする。
 * 浮動小数の誤差（例: 8.1 が 8.099999…）で境界を誤らないよう、いったん 0.001 単位に丸める
 * （記録の入力は最大で小数第 2 位まで）。
 * - 50m走: 0.1 秒単位に切り上げた整数（例: 8.04 秒 → 81 = 8.1 秒）
 * - それ以外: 小数を切り捨てた整数（例: 25.9kg → 25）
 */
function toJudgeValue(key: FitnessScoreKey, value: number): number {
  const thousandths = Math.round(value * 1000);
  if (key === "sprint_50m") return Math.ceil(thousandths / 100);
  return Math.floor(thousandths / 1000);
}

/**
 * 種目の記録を新体力テストの得点（1〜10 の整数）に換算する。値がなければ null。
 * 境界: 握力・長座体前屈・立ち幅とび・ソフトボール投げは小数を切り捨てて判定する
 * （ソフトボール投げは実施要項どおりメートル未満を切り捨て。例: 24.9m → 24m）。
 * 50m走は小数第 1 位で判定する（小数第 2 位は切り上げ。例: 8.04 秒 → 8.1 秒）。
 */
export function getFitnessScore(
  key: FitnessScoreKey,
  value: number | null | undefined,
  sex: PlayerSex
): number | null {
  const numeric = toMeasuredNumber(value);
  if (numeric == null) return null;
  const judge = toJudgeValue(key, numeric);
  const thresholds = SCORE_TABLES[sex][key];
  for (let i = 0; i < thresholds.length; i++) {
    const reached = key === "sprint_50m" ? judge <= thresholds[i] : judge >= thresholds[i];
    if (reached) return FITNESS_SCORE_MAX - i;
  }
  return 1;
}

/**
 * レーダーチャートの軸ラベルを種目名（label）から短くする種目。
 * 「ソフトボール投げ」（8文字）は 7 軸のチャートの左上に来て、幅 320px の画面で左端が切れるため短い名前にする
 * （カードの一覧は種目名のまま）。
 */
const RADAR_SUBJECT_OVERRIDES: Partial<Record<FitnessScoreKey, string>> = {
  softball_throw: "ソフト投げ",
};

/** StatsRadarChart に渡すデータ */
export interface FitnessRadarDatum {
  subject: string;
  value: number;
  fullMark: number;
}

/**
 * 体力測定の記録をレーダーチャートのデータにする（FITNESS_SCORE_KEYS の順。0〜10 点）。
 * 記録のない種目は軸から外す。軸ラベルは種目名（ソフトボール投げだけ「ソフト投げ」）。
 */
export function getFitnessRadarData(
  record: PlayerFitnessRecord,
  sex: PlayerSex
): FitnessRadarDatum[] {
  const data: FitnessRadarDatum[] = [];
  for (const key of FITNESS_SCORE_KEYS) {
    const score = getFitnessScore(key, toMeasuredNumber(record[key]), sex);
    if (score == null) continue;
    data.push({
      subject: RADAR_SUBJECT_OVERRIDES[key] ?? getFitnessField(key).label,
      value: score,
      fullMark: FITNESS_SCORE_MAX,
    });
  }
  return data;
}

/** 体力測定カードの種目ごとの行（記録と得点） */
export interface FitnessScoreRow {
  field: FitnessFieldDef;
  /** 記録の表示（単位なし） */
  valueText: string;
  /** 得点（性別が未登録・得点表のない種目（遠投）は null） */
  score: number | null;
}

/**
 * 体力測定カードに並べる種目ごとの記録と得点。
 * 得点を出す種目（FITNESS_SCORE_KEYS の順）→ 遠投（記録のみ）の順で、記録のある種目だけを返す。
 * sex が null（未登録）のときは得点をすべて null にする。
 */
export function getFitnessScoreRows(
  record: PlayerFitnessRecord,
  sex: PlayerSex | null
): FitnessScoreRow[] {
  const rows: FitnessScoreRow[] = [];
  const keys: readonly FitnessFieldKey[] = [...FITNESS_SCORE_KEYS, "throw_distance"];
  for (const key of keys) {
    const value = toMeasuredNumber(record[key]);
    if (value == null) continue;
    const field = getFitnessField(key);
    const score = sex && isFitnessScoreKey(key) ? getFitnessScore(key, value, sex) : null;
    rows.push({ field, valueText: formatFitnessValue(field, value), score });
  }
  return rows;
}
