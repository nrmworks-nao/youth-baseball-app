/**
 * 選手の課題（player_tasks）の「取り組み中」判定と、取り組み中の件数の受け取り。
 *
 * 取り組み中 = まだクリアされていない（cleared_at が NULL）課題。
 * 選手ダッシュボードの「取り組み中の課題」カード（getOpenPlayerTasks の .is("cleared_at", null)）、
 * 課題画面の「取り組み中」タブ（isOpenPlayerTask）、メンバー画面の選手カードの件数
 * （DB 関数 get_open_player_task_counts の cleared_at IS NULL）で同じ条件を使う。
 * どれかの条件を変えるときは、ほかも合わせて変えること。
 */

/** 取り組み中かどうかの判定に必要な列だけを持つ課題 */
export interface PlayerTaskStatusRow {
  cleared_at: string | null;
}

/** 課題が取り組み中（未クリア）かどうか */
export const isOpenPlayerTask = (task: PlayerTaskStatusRow): boolean => task.cleared_at === null;

/** get_open_player_task_counts が返す 1 行（選手ごとの取り組み中の課題の件数） */
export interface OpenPlayerTaskCountRow {
  player_id: string;
  open_count: number;
}

/** get_open_player_task_counts の 1 行の形をしているか */
export function isOpenPlayerTaskCountRow(value: unknown): value is OpenPlayerTaskCountRow {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.player_id === "string" &&
    typeof row.open_count === "number" &&
    Number.isInteger(row.open_count) &&
    row.open_count >= 0
  );
}

/**
 * get_open_player_task_counts の戻り値を「選手 ID → 件数」の Map にする。
 * 取り組み中の課題がない選手は関数の結果に出てこないためキーを持たない（表示側で 0 として扱う）。
 * 形が想定と違う場合は例外を投げる（呼び出し側で「取得失敗」として扱い、0 件とは区別する）。
 */
export function toOpenTaskCountMap(data: unknown): Map<string, number> {
  if (data === null) return new Map();
  if (!Array.isArray(data) || !data.every(isOpenPlayerTaskCountRow)) {
    throw new Error("課題の件数の形式が正しくありません");
  }
  return new Map(data.map((row) => [row.player_id, row.open_count]));
}
