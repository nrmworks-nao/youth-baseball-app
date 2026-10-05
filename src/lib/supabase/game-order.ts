/**
 * 試合の並び順（Supabase クエリ用）
 *
 * アプリ全体で試合を並べるときの順番を PostgREST の order で表す:
 *   1. game_date の降順
 *   2. start_time の降順（NULL はその日の末尾 = nullsFirst: false）
 *   3. タイブレーク列（登録日時・試合 ID など）で固定
 *
 * 画面・メモリ上で並べ替える場合は src/lib/utils/game-order.ts の比較関数を使う
 * （同じ順番になるよう、こちらと揃えて変更すること）。
 *
 * 注意: referencedTable を指定した order は埋め込みリソース（例: player_game_stats に埋め込んだ games）の
 * 中の並びにしか効かず、親行は並ばない。親行を試合の日時順にしたい場合は取得後に
 * byGameDateTimeDesc で並べ替える。
 */

/** order の引数（postgrest-js の order(column: string, options) と同じ形） */
interface OrderOptions {
  ascending?: boolean;
  nullsFirst?: boolean;
  referencedTable?: string;
}

/** order を順に掛けられるクエリビルダー（PostgrestFilterBuilder / PostgrestTransformBuilder） */
interface OrderableQuery<Q> {
  order(column: string, options?: OrderOptions): Q;
}

/** 日時が同じ試合の並びを固定する列 */
export interface GameOrderTiebreak {
  /** 列名（例: "created_at" / "id" / "game_id"） */
  column: string;
  /** 昇順なら true（省略時は降順） */
  ascending?: boolean;
}

export interface GameOrderOptions {
  /** 日時が同じ試合の並びを固定する列（省略時は created_at の降順） */
  tiebreak?: GameOrderTiebreak;
  /** 埋め込みリソースの試合を並べる場合の参照名（埋め込み側の並びにしか効かない点に注意） */
  referencedTable?: string;
}

/** 既定のタイブレーク（登録日時の新しい順。試合一覧 getGames と同じ） */
export const DEFAULT_GAME_ORDER_TIEBREAK: GameOrderTiebreak = {
  column: "created_at",
  ascending: false,
};

/**
 * クエリに試合の並び順（試合日の降順 → 開始時間の降順（空は同日の末尾）→ タイブレーク）を掛ける
 */
export function orderGamesByDateTimeDesc<Q extends OrderableQuery<Q>>(
  query: Q,
  options: GameOrderOptions = {}
): Q {
  const { tiebreak = DEFAULT_GAME_ORDER_TIEBREAK, referencedTable } = options;
  const ref = referencedTable ? { referencedTable } : {};
  return query
    .order("game_date", { ascending: false, ...ref })
    .order("start_time", { ascending: false, nullsFirst: false, ...ref })
    .order(tiebreak.column, { ascending: tiebreak.ascending ?? false, ...ref });
}
