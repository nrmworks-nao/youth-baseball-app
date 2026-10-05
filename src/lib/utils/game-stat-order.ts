/**
 * 試合の成績表（打撃・守備・投手）の並び順を決める純粋関数
 *
 * - 打撃・守備: スタメンの打順の順。途中出場の選手（代打・代走・守備交代）は、交代した選手の
 *   打順の枠で、元の選手のすぐ下に出場した順で並べる
 * - 投手: 登板した順（先発投手が先頭、そのあとは相手の打席に初めて投げた順）
 * - 並び順に出てこない選手（成績入力画面で手で追加した選手など）は最後に元の順番のまま並べる
 *
 * 試合詳細・スコアシート（認証後）と公開の試合結果ページ（サーバー側）の両方から使うため、
 * DOM・Supabase クライアントに触れない。
 */

import type { InningHalf } from "@/types/scorebook";

/** 並び順の決定に使う出場登録の列（game_lineups の一部） */
export interface StatOrderLineup {
  player_id: string;
  batting_order?: number | null;
  position?: string | null;
  is_starter: boolean;
}

/**
 * 並び順の決定に使う選手交代の列（Substitution の一部。DB の列名からの変換は呼び出し側で行う）
 * position_swap は出場中の選手同士の守備位置の入れ替えで、打順の枠は変わらない
 */
export interface StatOrderSubstitution {
  inning: number;
  inning_half: InningHalf;
  substitution_type: string;
  player_out_id: string;
  player_in_id: string;
  /** 入った選手の打順（退いた選手の打順。記録されていなければ null / undefined） */
  batting_order?: number | null;
  created_at?: string | null;
}

/** 並び順の決定に使うプレー記録の列（PlayByPlay の一部） */
export interface StatOrderPlay {
  inning: number;
  play_number: number;
  pitcher_id: string | null;
  /** 相手チームの打席（自チームの守備時の記録）。この行の pitcher_id が実際に投げた自チームの投手 */
  is_opponent_play?: boolean | null;
  created_at?: string | null;
}

/** 半イニングの並び（表 → 裏） */
const HALF_ORDER: Record<string, number> = { top: 0, bottom: 1 };

/** 投手の守備位置 */
const PITCHER_POSITION = "P";

/** 打順を持つか（1 以上の整数。0 や未設定は打順なし） */
function hasSlot(order: number | null | undefined): order is number {
  return typeof order === "number" && order > 0;
}

/**
 * 打順の並び（選手 ID の配列）を返す
 *
 * - スタメン（is_starter かつ打順あり）を打順の順に並べる
 * - 選手交代の記録を時系列（イニング → 表裏 → 記録した時刻）に追い、入った選手を「退いた選手の
 *   打順」の枠の末尾に加える（代打 → さらに代走のように連鎖しても同じ枠に並ぶ）。
 *   守備位置の入れ替え（position_swap）は打順を変えないので飛ばす。
 *   すでに並びにいる選手が入った（再出場）場合は、最初に出た位置のままにする
 * - 交代の記録に出てこないが打順を持つ登録行（旧データ・手動登録）は、その打順の枠の末尾に加える
 *
 * スコアシート（src/components/scorebook/ScoresheetGrid.tsx の buildRows）と同じ規則
 */
export function buildBattingOrder(
  lineups: readonly StatOrderLineup[],
  substitutions: readonly StatOrderSubstitution[]
): string[] {
  const playersBySlot = new Map<number, string[]>();
  const slotByPlayer = new Map<string, number>();
  const place = (playerId: string, slot: number) => {
    const list = playersBySlot.get(slot) ?? [];
    list.push(playerId);
    playersBySlot.set(slot, list);
    slotByPlayer.set(playerId, slot);
  };

  const starters = lineups
    .filter((l) => l.is_starter && hasSlot(l.batting_order))
    .sort((a, b) => (a.batting_order ?? 0) - (b.batting_order ?? 0));
  for (const l of starters) {
    if (slotByPlayer.has(l.player_id) || !hasSlot(l.batting_order)) continue;
    place(l.player_id, l.batting_order);
  }

  // 元の配列の位置を最後の比較に使い、同じ時刻の記録も記録順のままにする
  const orderedSubs = substitutions
    .map((sub, index) => ({ sub, index }))
    .sort(
      (a, b) =>
        a.sub.inning - b.sub.inning ||
        (HALF_ORDER[a.sub.inning_half] ?? 0) - (HALF_ORDER[b.sub.inning_half] ?? 0) ||
        (a.sub.created_at ?? "").localeCompare(b.sub.created_at ?? "") ||
        a.index - b.index
    );
  for (const { sub } of orderedSubs) {
    if (sub.substitution_type === "position_swap") continue;
    if (slotByPlayer.has(sub.player_in_id)) continue;
    const slot = slotByPlayer.get(sub.player_out_id) ?? sub.batting_order;
    if (!hasSlot(slot)) continue;
    place(sub.player_in_id, slot);
  }

  for (const l of lineups) {
    if (slotByPlayer.has(l.player_id) || !hasSlot(l.batting_order)) continue;
    place(l.player_id, l.batting_order);
  }

  return Array.from(playersBySlot.keys())
    .sort((a, b) => a - b)
    .flatMap((slot) => playersBySlot.get(slot) ?? []);
}

/**
 * 登板した順（選手 ID の配列）を返す
 *
 * - プレーの記録があれば、相手の打席（is_opponent_play）の pitcher_id が初めて出てくる順
 *   （イニング → プレー番号 → 記録した時刻の順）。実際に打者に投げた投手の順なので、
 *   選手交代の記録の入れ替え・訂正（守備位置の交換の重複など）に左右されない
 * - 相手の打席の記録がない場合（成績入力画面だけで入力した試合）は、スタメンで守備位置が投手（P）の
 *   選手（先発投手）だけを返す。それ以外の登板順は分からないため決めない
 */
export function buildPitchingOrder(
  lineups: readonly StatOrderLineup[],
  plays: readonly StatOrderPlay[]
): string[] {
  const opponentPlays = plays
    .map((play, index) => ({ play, index }))
    .filter(({ play }) => play.is_opponent_play === true && !!play.pitcher_id)
    .sort(
      (a, b) =>
        a.play.inning - b.play.inning ||
        a.play.play_number - b.play.play_number ||
        (a.play.created_at ?? "").localeCompare(b.play.created_at ?? "") ||
        a.index - b.index
    );

  if (opponentPlays.length > 0) {
    const order: string[] = [];
    const seen = new Set<string>();
    for (const { play } of opponentPlays) {
      const pitcherId = play.pitcher_id;
      if (!pitcherId || seen.has(pitcherId)) continue;
      seen.add(pitcherId);
      order.push(pitcherId);
    }
    return order;
  }

  const starter = lineups.find((l) => l.is_starter && l.position === PITCHER_POSITION);
  return starter ? [starter.player_id] : [];
}

/**
 * 行を選手 ID の並び順に並べ替える（元の配列は変更しない）
 *
 * 並び順に出てくる選手を先にその順で、出てこない選手はそのあとに元の順番のまま並べる
 */
export function sortByPlayerOrder<T extends { player_id: string }>(
  rows: readonly T[],
  order: readonly string[]
): T[] {
  const rank = new Map<string, number>();
  order.forEach((playerId, i) => {
    if (!rank.has(playerId)) rank.set(playerId, i);
  });
  return rows
    .map((row, index) => ({ row, index, rank: rank.get(row.player_id) }))
    .sort((a, b) => {
      if (a.rank !== undefined && b.rank !== undefined) return a.rank - b.rank || a.index - b.index;
      if (a.rank !== undefined) return -1;
      if (b.rank !== undefined) return 1;
      return a.index - b.index;
    })
    .map(({ row }) => row);
}
