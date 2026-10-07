/**
 * 出欠のコメント（event_attendances.note）の保存値
 *
 * - 保護者自身のコメントは保護者自身の行（player_id なし）の note、
 *   選手のコメントはその選手の行（player_id あり）の note に保存する
 * - 前後の空白を除き、空なら null（以前のコメントを消せるよう、undefined ではなく null で更新する）
 */
export function toAttendanceNote(input: string | null | undefined): string | null {
  const trimmed = (input ?? "").trim();
  return trimmed === "" ? null : trimmed;
}
