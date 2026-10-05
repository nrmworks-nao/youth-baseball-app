/**
 * 試合の並び順（画面・メモリ上での並べ替え用）
 *
 * アプリ全体で試合を並べるときの順番:
 *   1. 試合日（game_date）の新しい順
 *   2. 同じ日の中では開始時間（start_time）の遅い順（開始時間が空の試合はその日の一番下）
 *   3. 日時が同じ場合は呼び出し側のタイブレーク（登録日時・試合 ID など）で固定する
 *
 * DB 側で並べる場合は src/lib/supabase/game-order.ts の orderGamesByDateTimeDesc を使う
 * （同じ順番になるよう、こちらと揃えて変更すること）。
 */

/** 並べ替えに使う試合の日時（game_date は "YYYY-MM-DD"、start_time は DB の TIME 型の "HH:MM:SS"） */
export interface GameDateTime {
  game_date: string;
  /** 開始時間（未設定は null / undefined / 空文字） */
  start_time?: string | null;
}

/** 2 つの値の比較関数 */
export type Comparator<T> = (a: T, b: T) => number;

/** 文字列の昇順（タイブレーク用） */
export function compareStringAsc(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** 文字列の降順（タイブレーク用。ISO 8601 の登録日時は文字列比較で新しい順になる） */
export function compareStringDesc(a: string, b: string): number {
  return compareStringAsc(b, a);
}

/** 開始時間を取り出す（未設定・空文字は null） */
function startTimeOrNull(startTime: string | null | undefined): string | null {
  return typeof startTime === "string" && startTime !== "" ? startTime : null;
}

/**
 * 試合の日時で比較する（試合日の新しい順 → 同日内は開始時間の遅い順、開始時間なしは同日の末尾）
 * 日時が同じなら tiebreak の結果を返す（省略時は 0）
 */
export function compareGamesByDateTimeDesc<T extends GameDateTime>(
  a: T,
  b: T,
  tiebreak?: Comparator<T>
): number {
  if (a.game_date !== b.game_date) {
    return compareStringDesc(a.game_date, b.game_date);
  }
  const aTime = startTimeOrNull(a.start_time);
  const bTime = startTimeOrNull(b.start_time);
  if (aTime !== null && bTime !== null) {
    const byTime = compareStringDesc(aTime, bTime);
    if (byTime !== 0) return byTime;
  } else if (aTime !== null || bTime !== null) {
    // 開始時間がある試合を先にする（空の試合は同日の末尾）
    return aTime !== null ? -1 : 1;
  }
  return tiebreak ? tiebreak(a, b) : 0;
}

/**
 * 試合に紐づく行（試合成績など）を試合の日時順で並べる比較関数を作る
 *
 * @param getGame 行から試合の日時を取り出す。試合が取れない行（RLS で埋め込みが null など）は
 *   null を返す。null の行は試合の日時を持つ行より後ろに置く
 * @param tiebreak 試合の日時が同じ（または両方 null）のときの比較
 */
export function byGameDateTimeDesc<T>(
  getGame: (item: T) => GameDateTime | null | undefined,
  tiebreak?: Comparator<T>
): Comparator<T> {
  return (a, b) => {
    const ga = getGame(a);
    const gb = getGame(b);
    if (ga && gb) {
      const byDateTime = compareGamesByDateTimeDesc(ga, gb);
      if (byDateTime !== 0) return byDateTime;
    } else if (ga || gb) {
      return ga ? -1 : 1;
    }
    return tiebreak ? tiebreak(a, b) : 0;
  };
}
