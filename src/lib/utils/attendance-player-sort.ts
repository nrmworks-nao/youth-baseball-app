import { comparePlayersDefault, type SortablePlayer } from "@/lib/utils/player-sort";

/**
 * イベントの参加者リストの選手（「部員」カード）の並び順
 *
 * 1. 出欠のステータスでグループ分けし、参加 → 欠席 → 未定 → 未回答 の順に並べる
 *    （遅刻はステータス判定の段階で「未定」として扱われる）
 * 2. 各グループの中は学年の降順 → 名前の昇順（メンバー画面の選手タブの既定と同じ comparePlayersDefault）
 */

/** 参加者リストの選手の出欠ステータス（回答していない選手は「未回答」） */
export type AttendancePlayerStatus = "attending" | "absent" | "undecided" | "no_response";

/** ステータスごとのグループ順（小さいほど先） */
const STATUS_ORDER: Record<AttendancePlayerStatus, number> = {
  attending: 0,
  absent: 1,
  undecided: 2,
  no_response: 3,
};

/** 並び替えに使う参加者リストの選手の項目 */
export interface SortableAttendancePlayer extends SortablePlayer {
  /** 出欠ステータス */
  status: AttendancePlayerStatus;
}

/** 参加者リストの並び順で 2 人の選手を比較する（Array.prototype.sort に渡す想定） */
export function compareAttendancePlayers(
  a: SortableAttendancePlayer,
  b: SortableAttendancePlayer
): number {
  const byStatus = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
  if (byStatus !== 0) return byStatus;
  return comparePlayersDefault(a, b);
}
