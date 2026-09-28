/** 測定値の入力欄の文字列を解釈した結果 */
export type ParsedMeasurementInput =
  | { ok: true; value: number | null }
  | { ok: false };

/**
 * 測定値の入力欄の文字列を数値にする。
 * 空欄は null（未測定。修正時はその項目を空にする）、数値として読めない文字列は ok: false。
 * 値の範囲（0 より大きい・整数か）は呼び出し側で種目ごとに確かめる。
 */
export function parseMeasurementInput(raw: string): ParsedMeasurementInput {
  const text = raw.trim();
  if (text === "") return { ok: true, value: null };
  const value = Number(text);
  if (!Number.isFinite(value)) return { ok: false };
  return { ok: true, value };
}
