/**
 * 出場中の選手どうしの守備位置の変更（ローテーション・複数組の交換）
 *
 * 1回の操作で最大5人分の守備位置の変更をまとめて登録する（投手→中堅、中堅→右翼、右翼→投手 など）。
 * 保存は game_substitutions に1人1行（sub_type = 'position_swap'、player_out_id = player_in_id = 動く選手、
 * new_position = 新しい守備位置）で、1回の操作の行は1つの INSERT 文でまとめて保存する。
 * 同じ文で入れた行は created_at（トランザクション開始時刻）が同じになるため、created_at が同じ行を
 * 1つの交代（グループ）として扱い、取り消しもグループ単位で行う。
 *
 * 旧形式（2026-10-06 以前）の2人の交換は player_out_id ≠ player_in_id の1行で、2人の守備位置を交換する。
 * React・Supabase に依存しない。
 */

import { POSITION_LABEL_MAP } from "@/lib/constants/baseball";
import type { LineupEntry, Substitution } from "@/types/scorebook";

/** 1回の操作で守備位置を変更できる最大人数 */
export const MAX_POSITION_CHANGES = 5;

/** 守備位置の変更の入力1行（未選択は空文字） */
export interface PositionChangeInput {
  playerId: string;
  newPosition: string;
}

/** 守備位置の変更の検証結果 */
export interface PositionChangeValidation {
  /** 行ごとのエラー（添字は入力の行。エラーのない行は空配列） */
  rowErrors: string[][];
  /** 行に結びつかないエラー（人数の上限など） */
  generalErrors: string[];
  /** エラーが1件もない */
  isValid: boolean;
}

function positionText(position: string): string {
  return POSITION_LABEL_MAP[position] ?? position;
}

/**
 * 守備位置の変更（最大5人）を検証する
 *
 * - 6人以上は登録できない
 * - 選手・新しい守備位置が未選択の行はエラー
 * - 出場中でない選手は選べない
 * - 同じ選手を2回選んでいない
 * - 今と同じ守備位置への変更は不可
 * - 新しい守備位置が重複していない
 * - 変更後も出場中の全選手の守備位置がそれぞれ1人ずつ（変更しない選手の守備位置と重ならない・
 *   動いた選手の元の守備位置が空かない）
 *
 * @param activeLineup 出場中の選手（is_active の打順表）
 */
export function validatePositionChanges(
  activeLineup: readonly LineupEntry[],
  rows: readonly PositionChangeInput[]
): PositionChangeValidation {
  const rowErrors: string[][] = rows.map(() => []);
  const generalErrors: string[] = [];

  if (rows.length > MAX_POSITION_CHANGES) {
    generalErrors.push(`一度に変更できるのは${MAX_POSITION_CHANGES}人までです`);
  }
  if (rows.length === 0) {
    generalErrors.push("変更する選手を選んでください");
  }

  const entryById = new Map(activeLineup.filter((e) => e.is_active).map((e) => [e.player_id, e]));
  const nameOf = (playerId: string) => entryById.get(playerId)?.player_name || "選手";

  // 行ごとの検証（未選択・出場中でない・同じ選手・今と同じ守備位置・新しい守備位置の重複）
  const firstRowOfPlayer = new Map<string, number>();
  const firstRowOfPosition = new Map<string, number>();
  // 後半の「変更後の守備位置」の検証に使う、選手と守備位置の両方が正しい行
  const usable: Array<{ index: number; entry: LineupEntry; newPosition: string }> = [];

  rows.forEach((row, i) => {
    const errors = rowErrors[i];
    if (!row.playerId || !row.newPosition) {
      errors.push("選手と新しい守備位置を選んでください");
      return;
    }
    const entry = entryById.get(row.playerId);
    if (!entry) {
      errors.push("出場中の選手を選んでください");
      return;
    }
    const samePlayerRow = firstRowOfPlayer.get(row.playerId);
    if (samePlayerRow !== undefined) {
      errors.push(`${samePlayerRow + 1}行目と同じ選手（${nameOf(row.playerId)}）です`);
      return;
    }
    firstRowOfPlayer.set(row.playerId, i);

    if (entry.position === row.newPosition) {
      errors.push(`今と同じ守備位置（${positionText(row.newPosition)}）です`);
      return;
    }
    const samePositionRow = firstRowOfPosition.get(row.newPosition);
    if (samePositionRow !== undefined) {
      errors.push(
        `${samePositionRow + 1}行目と新しい守備位置（${positionText(row.newPosition)}）が重なっています`
      );
      return;
    }
    firstRowOfPosition.set(row.newPosition, i);
    usable.push({ index: i, entry, newPosition: row.newPosition });
  });

  // 変更後の守備位置の検証（行ごとの検証を通った行だけで判定する）
  const movingIds = new Set(usable.map((u) => u.entry.player_id));
  const newPositions = new Set(usable.map((u) => u.newPosition));
  for (const u of usable) {
    // 新しい守備位置に、変更しない出場中の選手がいる → 重なる
    const occupant = activeLineup.find(
      (e) => e.is_active && e.position === u.newPosition && !movingIds.has(e.player_id)
    );
    if (occupant) {
      rowErrors[u.index].push(
        `${positionText(u.newPosition)}には${occupant.player_name || "選手"}がいます。${
          occupant.player_name || "その選手"
        }の変更も加えてください`
      );
    }
    // 動いた選手の元の守備位置に誰も入らない → 空く
    const oldPosition = u.entry.position;
    if (oldPosition && !newPositions.has(oldPosition)) {
      rowErrors[u.index].push(
        `${u.entry.player_name || "この選手"}の今の守備位置（${positionText(
          oldPosition
        )}）が空きます。${positionText(oldPosition)}に入る選手を加えてください`
      );
    }
  }

  const isValid = generalErrors.length === 0 && rowErrors.every((e) => e.length === 0);
  return { rowErrors, generalErrors, isValid };
}

/**
 * 守備位置の変更の保存行を作る（1人1行。player_out_id = player_in_id = 動く選手）
 * 検証（validatePositionChanges）を通った入力を渡すこと
 */
export function buildPositionChangeSubstitutions(
  base: Pick<Substitution, "game_id" | "team_id" | "inning" | "inning_half">,
  rows: readonly PositionChangeInput[]
): Array<Omit<Substitution, "id" | "created_at">> {
  return rows.map((row) => ({
    ...base,
    substitution_type: "position_swap",
    player_out_id: row.playerId,
    player_in_id: row.playerId,
    position: row.newPosition,
  }));
}

/**
 * 守備位置の変更の行か（新形式: 1人1行。player_out_id = player_in_id の position_swap）
 * 旧形式の2人の交換（player_out_id ≠ player_in_id）は false
 */
export function isPositionChangeRow(sub: Pick<Substitution, "substitution_type" | "player_out_id" | "player_in_id">): boolean {
  return sub.substitution_type === "position_swap" && sub.player_out_id === sub.player_in_id;
}

/**
 * 交代記録を1回の操作ごとのグループに分ける（記録順を保つ）
 *
 * 連続する行のうち created_at が同じものを1つのグループにする（1回の操作の行は1つの INSERT 文で
 * 保存するため created_at が同じ）。created_at のない行（保存前の行など）は1行で1グループ
 */
export function groupSubstitutions<T extends Pick<Substitution, "created_at">>(subs: readonly T[]): T[][] {
  const groups: T[][] = [];
  for (const sub of subs) {
    const last = groups[groups.length - 1];
    if (last && sub.created_at && last[0].created_at === sub.created_at) {
      last.push(sub);
    } else {
      groups.push([sub]);
    }
  }
  return groups;
}
