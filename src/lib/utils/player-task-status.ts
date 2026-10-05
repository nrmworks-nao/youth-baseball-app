/**
 * 選手の課題（player_tasks）の「取り組み中」判定と件数集計。
 *
 * 取り組み中 = まだクリアされていない（cleared_at が NULL）課題。
 * 選手ダッシュボードの「取り組み中の課題」カード（getOpenPlayerTasks の .is("cleared_at", null)）、
 * 課題画面の「取り組み中」タブ、メンバー画面の選手カードの件数で同じ条件を使う。
 * DB 側で絞り込むクエリ（.is("cleared_at", null)）を変えるときは、この関数も合わせて変えること。
 */

/** 取り組み中かどうかの判定に必要な列だけを持つ課題 */
export interface PlayerTaskStatusRow {
  cleared_at: string | null;
}

/** 件数集計に必要な列だけを持つ課題 */
export interface PlayerTaskCountRow extends PlayerTaskStatusRow {
  player_id: string;
}

/** 課題が取り組み中（未クリア）かどうか */
export const isOpenPlayerTask = (task: PlayerTaskStatusRow): boolean => task.cleared_at === null;

/**
 * 取り組み中の課題を選手ごとに数える。
 * 課題が 1 件もない選手はキーを持たない（表示側で 0 として扱う）。
 */
export function countOpenTasksByPlayer(
  tasks: readonly PlayerTaskCountRow[]
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const task of tasks) {
    if (!isOpenPlayerTask(task)) continue;
    counts.set(task.player_id, (counts.get(task.player_id) ?? 0) + 1);
  }
  return counts;
}
