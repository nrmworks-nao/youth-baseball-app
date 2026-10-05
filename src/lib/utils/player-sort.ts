/**
 * 選手の並び替え（メンバー画面の選手タブ・イベントの参加者リストで共用）
 *
 * - 学年: grade の数値で比較（未設定は 0 扱い）
 * - 背番号: number の数値で比較（未設定は 999 扱い）
 * - 名前: name を localeCompare(…, "ja") で比較
 * 既定の並び順は「学年の降順（上級生が先）→ 名前の昇順」。
 */

export type PlayerSortKey = "grade" | "number" | "name";
export type SortDirection = "asc" | "desc";

/** 並び替えに使う選手の項目 */
export interface SortablePlayer {
  name: string;
  grade?: number | null;
  number?: number | null;
}

/** 1 つのキー・方向で 2 人の選手を比較する（Array.prototype.sort に渡す想定） */
export function comparePlayersBy(
  a: SortablePlayer,
  b: SortablePlayer,
  key: PlayerSortKey,
  dir: SortDirection
): number {
  const mul = dir === "asc" ? 1 : -1;
  if (key === "grade") return mul * ((a.grade ?? 0) - (b.grade ?? 0));
  if (key === "number") return mul * ((a.number ?? 999) - (b.number ?? 999));
  return mul * a.name.localeCompare(b.name, "ja");
}

/** 既定の第 1 キー（学年の降順） */
export const DEFAULT_PLAYER_SORT_PRIMARY: { key: PlayerSortKey; dir: SortDirection } = {
  key: "grade",
  dir: "desc",
};

/** 既定の第 2 キー（名前の昇順） */
export const DEFAULT_PLAYER_SORT_SECONDARY: { key: PlayerSortKey; dir: SortDirection } = {
  key: "name",
  dir: "asc",
};

/** 既定の並び順（学年の降順 → 名前の昇順）で比較する */
export function comparePlayersDefault(a: SortablePlayer, b: SortablePlayer): number {
  const c = comparePlayersBy(
    a,
    b,
    DEFAULT_PLAYER_SORT_PRIMARY.key,
    DEFAULT_PLAYER_SORT_PRIMARY.dir
  );
  if (c !== 0) return c;
  return comparePlayersBy(
    a,
    b,
    DEFAULT_PLAYER_SORT_SECONDARY.key,
    DEFAULT_PLAYER_SORT_SECONDARY.dir
  );
}
