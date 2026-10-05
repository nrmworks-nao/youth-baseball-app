/**
 * 公開試合（結果ページ・ライブ速報ページ）の表示に使う純粋関数と定数
 *
 * サーバー（src/lib/supabase/public-game.ts）とクライアント（ライブ速報ページ）の両方から使うため、
 * DOM・Supabase クライアントに触れない関数だけを置く。
 */

import type { PublicGameSummary, PublicPlayRow } from "@/types";
import { AT_BAT_CONTINUING_RESULTS } from "@/lib/scorebook/play-kinds";

/**
 * 打席が継続するプレー（盗塁・盗塁死・牽制死・暴投・捕逸・牽制悪送球は走者、相手投手交代は特殊プレー）。現在の打者の判定に使わない
 * （分類は src/lib/scorebook/play-kinds.ts に集約）
 */
export { AT_BAT_CONTINUING_RESULTS };

/** ライブ速報ページの「直近のプレー」に出す件数 */
export const LIVE_RECENT_PLAYS_COUNT = 5;

/** 安打に当たる打席結果 */
const HIT_RESULTS: ReadonlySet<string> = new Set(["single", "double", "triple", "homerun"]);

/**
 * 個人成績を表示しない設定のとき、ライブ速報に返すプレー記録を絞る
 *
 * 「現在の打者」「直近のプレー」は試合経過として表示するため、直近の数件と、現在の打者の判定に使う
 * 最後の打席（盗塁などの打席が継続するプレーより前にある場合）だけを残す。それより前のプレー
 * （打席ごとの結果の一覧＝スコアシートに当たる記録）は返さない。順序は元のまま
 *
 * @param ownPlays 自チームの攻撃のプレー（相手打席を除いたもの、記録順）
 */
export function selectLivePlays(ownPlays: readonly PublicPlayRow[]): PublicPlayRow[] {
  const keep = new Set<number>();
  const start = Math.max(0, ownPlays.length - LIVE_RECENT_PLAYS_COUNT);
  for (let i = start; i < ownPlays.length; i++) keep.add(i);
  for (let i = ownPlays.length - 1; i >= 0; i--) {
    if (!AT_BAT_CONTINUING_RESULTS.has(ownPlays[i].result)) {
      keep.add(i);
      break;
    }
  }
  return ownPlays.filter((_, i) => keep.has(i));
}

/**
 * スコアボードのチーム合計（安打数・失策数）
 * 安打数は選手成績があればその合計、なければプレー記録の安打の数。失策数はプレー記録の失策の数
 *
 * @param stats 選手試合成績（打席に立った選手の分）
 * @param ownPlays 自チームの攻撃のプレー（相手打席を除いたもの）
 */
export function calcPublicGameSummary(
  stats: readonly { at_bats: number; hits: number; walks: number }[],
  ownPlays: readonly Pick<PublicPlayRow, "result" | "error_by">[]
): PublicGameSummary {
  const battingStats = stats.filter((s) => s.at_bats > 0 || s.hits > 0 || s.walks > 0);
  const hits =
    battingStats.length > 0
      ? battingStats.reduce((sum, s) => sum + s.hits, 0)
      : ownPlays.filter((p) => HIT_RESULTS.has(p.result)).length;
  const errors = ownPlays.filter((p) => p.error_by !== null && p.error_by !== undefined).length;
  return { hits, errors };
}
