import { comparePlayersDefault, type SortablePlayer } from "@/lib/utils/player-sort";

/**
 * イベントの参加者リストの選手（「部員」カード）の並び順
 *
 * 1. 回答あり（参加・欠席・未定のいずれか）の選手が先、未回答の選手が後
 * 2. その中で学年の降順 → 名前の昇順（メンバー画面の選手タブの既定と同じ comparePlayersDefault）
 *
 * 回答ありの中では、参加・欠席・未定の種類では並べ替えない。
 */

/** 並び替えに使う参加者リストの選手の項目 */
export interface SortableAttendancePlayer extends SortablePlayer {
  /** 出欠の回答があるか（参加・欠席・未定のいずれか） */
  hasResponse: boolean;
}

/** 参加者リストの並び順で 2 人の選手を比較する（Array.prototype.sort に渡す想定） */
export function compareAttendancePlayers(
  a: SortableAttendancePlayer,
  b: SortableAttendancePlayer
): number {
  if (a.hasResponse !== b.hasResponse) return a.hasResponse ? -1 : 1;
  return comparePlayersDefault(a, b);
}
