/**
 * プレー時点の守備位置（守備番号 → 選手）を求める
 *
 * 守備経過（"6-3" など）の数字を選手に割り当てるとき、試合の最後の守備位置ではなく、
 * そのプレーの時点でその守備位置にいた選手に付けるために使う。
 * スタメンの守備位置に、プレーより前に記録した選手交代（控えとの交代・守備位置の変更・投手交代）を
 * 記録順に適用して求める（適用は game-engine の recordSubstitution と同じ）。
 * React・Supabase に依存しない。
 */

import {
  FIELDING_NUMBERS,
  formatPositionLabel,
  formatPositionShort,
} from "@/lib/constants/baseball";
import { createInitialState, recordSubstitution } from "@/lib/scorebook/game-engine";
import type { InningHalf, LineupEntry, PlayByPlay, Substitution } from "@/types/scorebook";

/** プレー時点の守備位置（守備番号 1〜9 → player_id）。DH など番号のない守備位置は含めない */
export type FieldersAtPlay = ReadonlyMap<number, string>;

const HALF_ORDER: Record<InningHalf, number> = { top: 0, bottom: 1 };

function halfIndex(inning: number, half: InningHalf): number {
  return inning * 2 + HALF_ORDER[half];
}

/**
 * 選手交代がプレーより前に記録されたか
 *
 * 両方に記録時刻（created_at）があれば時刻で比べる。どちらかになければイニング・表裏で比べ、
 * 同じ半イニングの交代はプレーより前とみなす（守備位置の変更は守備に就く前に行うことが多いため）
 */
export function isSubstitutionBeforePlay(
  sub: Pick<Substitution, "inning" | "inning_half" | "created_at">,
  play: Pick<PlayByPlay, "inning" | "inning_half" | "created_at">
): boolean {
  if (sub.created_at && play.created_at) {
    return sub.created_at < play.created_at;
  }
  return halfIndex(sub.inning, sub.inning_half) <= halfIndex(play.inning, play.inning_half);
}

/** 打順表の出場中の選手から、守備番号 → 選手を作る */
function toFielders(order: readonly LineupEntry[]): FieldersAtPlay {
  const fielders = new Map<number, string>();
  for (const entry of order) {
    if (!entry.is_active) continue;
    const number = FIELDING_NUMBERS[entry.position];
    if (number !== undefined) fielders.set(number, entry.player_id);
  }
  return fielders;
}

/**
 * プレーごとに、そのプレーの時点の守備位置（守備番号 → 選手）を求める（戻り値の添字は plays と同じ）
 *
 * @param startingLineup スタメン（守備位置はスタメンの守備位置。is_active でない行は使わない）
 * @param subs 選手交代の記録（記録順）
 * @param plays プレーの記録
 */
export function resolveFieldersByPlay(
  startingLineup: readonly LineupEntry[],
  subs: readonly Substitution[],
  plays: readonly PlayByPlay[]
): FieldersAtPlay[] {
  const initial = createInitialState("", "", [...startingLineup], 0, false);
  // 適用した交代の集合ごとに結果を使い回す（ほとんどのプレーは同じ交代の集合になる）
  const cache = new Map<string, FieldersAtPlay>();
  return plays.map((play) => {
    const applied: number[] = [];
    subs.forEach((sub, i) => {
      if (isSubstitutionBeforePlay(sub, play)) applied.push(i);
    });
    const key = applied.join(",");
    const cached = cache.get(key);
    if (cached) return cached;
    let state = initial;
    for (const i of applied) state = recordSubstitution(state, subs[i]);
    const fielders = toFielders(state.currentBattingOrder);
    cache.set(key, fielders);
    return fielders;
  });
}

/** プレー時点の守備位置で、選手の守備番号を引く（守備に就いていなければ null） */
export function fieldingNumberOf(fielders: FieldersAtPlay, playerId: string): number | null {
  for (const [number, id] of fielders) {
    if (id === playerId) return number;
  }
  return null;
}

// ============================================================
// 守備位置の変遷（スコアシート・試合詳細・公開ページの表示用）
// ============================================================

/** 選手の守備位置の変遷の1区間（inning が null はスタメンの守備位置） */
export interface PositionStint {
  position: string;
  inning: number | null;
}

/** 守備位置の変遷を求めるための出場登録（GameLineup の一部） */
export interface PositionHistoryLineup {
  player_id: string;
  batting_order?: number | null;
  position?: string | null;
  is_starter?: boolean | null;
}

/** 守備位置の変遷を求めるための交代記録（Substitution の一部） */
export type PositionHistorySubstitution = Pick<
  Substitution,
  "inning" | "substitution_type" | "player_out_id" | "player_in_id" | "position" | "created_at"
> & { inning_half: InningHalf; batting_order?: number | null };

/**
 * 選手ごとの守備位置の変遷を求める（選手 ID → [スタメンの守備位置, 変更後の守備位置, ...]）
 *
 * スタメンの守備位置に交代記録を記録順に適用し、1回の操作（created_at が同じ連続した行）ごとに
 * 守備位置が変わった選手・途中出場した選手の新しい守備位置を、その交代のイニングで追加する
 * （1回の操作の途中で守備位置が重なった状態は記録しない）。守備位置のない選手は含めない
 */
export function buildPositionHistory(
  lineups: readonly PositionHistoryLineup[],
  subs: readonly PositionHistorySubstitution[]
): Map<string, PositionStint[]> {
  const starters: LineupEntry[] = lineups
    .filter((l) => l.is_starter)
    .map((l) => ({
      player_id: l.player_id,
      player_name: "",
      player_number: 0,
      position: l.position ?? "",
      batting_order: l.batting_order ?? 0,
      is_active: true,
    }));
  let state = createInitialState("", "", starters, 0, false);
  const history = new Map<string, PositionStint[]>();
  for (const e of starters) {
    if (e.position) history.set(e.player_id, [{ position: e.position, inning: null }]);
  }

  const activePositions = () =>
    new Map(
      state.currentBattingOrder.filter((e) => e.is_active).map((e) => [e.player_id, e.position])
    );

  let i = 0;
  while (i < subs.length) {
    // 1回の操作の行（created_at が同じ連続した行）をまとめて適用する
    let j = i + 1;
    while (j < subs.length && subs[i].created_at && subs[j].created_at === subs[i].created_at) j++;
    const before = activePositions();
    for (const sub of subs.slice(i, j)) {
      state = recordSubstitution(state, {
        ...sub,
        game_id: "",
        team_id: "",
        batting_order: sub.batting_order ?? undefined,
      });
    }
    const inning = subs[i].inning;
    for (const [playerId, position] of activePositions()) {
      if (!position || before.get(playerId) === position) continue;
      const stints = history.get(playerId) ?? [];
      stints.push({ position, inning });
      history.set(playerId, stints);
    }
    i = j;
  }
  return history;
}

/**
 * 守備位置の変遷を表示用の文字列にする
 * - 短い表示（スコアシート）: "1投→8中(4回)"
 * - 通常の表示（試合詳細）: "1 投手 → 8 中堅（4回）"
 */
export function formatPositionHistory(
  stints: readonly PositionStint[],
  variant: "short" | "label" = "label"
): string {
  return stints
    .map((s) => {
      const text = variant === "short" ? formatPositionShort(s.position) : formatPositionLabel(s.position);
      if (s.inning === null) return text;
      return variant === "short" ? `${text}(${s.inning}回)` : `${text}（${s.inning}回）`;
    })
    .join(variant === "short" ? "→" : " → ");
}
