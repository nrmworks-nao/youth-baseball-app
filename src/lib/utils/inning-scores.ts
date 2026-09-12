/**
 * イニングスコア（games.inning_scores）正規化ユーティリティ
 *
 * games.inning_scores（JSONB）には過去の実装差により2つの形式が混在している。
 *   - 正規形式（配列）: [{ inning: 1, score_team: 0, score_opponent: 2 }, ...]
 *   - 旧形式（オブジェクト）: { team: [0, 0, 0], opponent: [1, 0, 8] }
 *     旧バージョンのライブスコア機能が書き込んだレガシーデータ。
 *
 * 旧形式のまま .map() / .reduce() を呼ぶと
 * 「d.map is not a function」で画面全体が落ちるため、
 * DB・API からデータを取得する境界で必ず本関数を通して InningScore[] に正規化する。
 *
 * 正規化ルール:
 *   - 配列形式: オブジェクトでない要素はスキップ。数値でないスコアは 0、
 *     数値でない inning は配列インデックス+1 にフォールバックする。
 *   - 旧オブジェクト形式: team / opponent の長い方の長さに合わせ、欠損は 0 で埋める。
 *   - null / undefined / その他（文字列・数値など）: 空配列を返す。
 */

import type { InningScore } from "@/types";

/** 有限数値ならその値、それ以外は 0 にフォールバック */
function toScore(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/** 配列形式（正規形式）の要素を InningScore に変換する */
function fromArray(value: unknown[]): InningScore[] {
  const result: InningScore[] = [];

  value.forEach((item, index) => {
    // オブジェクト以外（null・数値・配列など）は不正な要素としてスキップ
    if (typeof item !== "object" || item === null || Array.isArray(item)) return;

    const inning = "inning" in item ? toScore(item.inning) : 0;

    result.push({
      // inning が欠損・非数値・0以下なら並び順から補完する
      inning: inning > 0 ? inning : index + 1,
      score_team: "score_team" in item ? toScore(item.score_team) : 0,
      score_opponent: "score_opponent" in item ? toScore(item.score_opponent) : 0,
    });
  });

  return result;
}

/** 旧オブジェクト形式 { team: number[], opponent: number[] } を InningScore[] に変換する */
function fromLegacyObject(value: object): InningScore[] {
  const team: unknown[] =
    "team" in value && Array.isArray(value.team) ? value.team : [];
  const opponent: unknown[] =
    "opponent" in value && Array.isArray(value.opponent) ? value.opponent : [];

  const length = Math.max(team.length, opponent.length);

  return Array.from({ length }, (_, index) => ({
    inning: index + 1,
    score_team: toScore(team[index]),
    score_opponent: toScore(opponent[index]),
  }));
}

/**
 * inning_scores を InningScore[] に正規化する
 * @param value DB / API から取得した inning_scores の生値
 */
export function normalizeInningScores(value: unknown): InningScore[] {
  if (value === null || value === undefined) return [];

  if (Array.isArray(value)) return fromArray(value);

  if (typeof value === "object") return fromLegacyObject(value);

  return [];
}

/** スコア表の行（自チーム / 相手チーム） */
export type InningScoreSide = "team" | "opponent";

/** 実施されなかった最終回裏（後攻がリードしたまま表が終わり、裏の攻撃が行われなかった） */
export interface UnplayedFinalHalf {
  inning: number;
  /** 「×」を表示する側（後攻チーム） */
  side: InningScoreSide;
}

/**
 * 試合終了後のスコア表で「実施されなかった最終回裏」を求める。
 *
 * 後攻チームが最終回の表を終えた時点でリードしていれば裏の攻撃は行われない
 * （規定回での勝ち・コールドゲーム・時間切れのいずれも同じ）。野球のスコアボードの慣例に合わせ、
 * 該当セルは 0 ではなく「×」と表示する（isUnplayedCell で判定する）。
 *
 * 判定: status が completed、かつ inning_scores の最終回で後攻の得点が 0、
 *       かつ後攻がその時点（= 最終回までの合計）でリードしている場合。該当しなければ null。
 * 後攻は is_home が true なら自チーム、false / 未設定なら相手チーム。
 */
export function getUnplayedFinalHalf(
  inningScores: InningScore[],
  game: { status?: string | null; is_home?: boolean | null }
): UnplayedFinalHalf | null {
  if (game.status !== "completed" || inningScores.length === 0) return null;

  const lastInning = Math.max(...inningScores.map((s) => s.inning));
  const last = inningScores.find((s) => s.inning === lastInning);
  if (!last) return null;

  const isHome = game.is_home ?? false;
  const homeLastScore = isHome ? last.score_team : last.score_opponent;
  if (homeLastScore !== 0) return null;

  const teamTotal = inningScores.reduce((sum, s) => sum + s.score_team, 0);
  const opponentTotal = inningScores.reduce((sum, s) => sum + s.score_opponent, 0);
  const homeTotal = isHome ? teamTotal : opponentTotal;
  const visitorTotal = isHome ? opponentTotal : teamTotal;
  if (homeTotal <= visitorTotal) return null;

  return { inning: lastInning, side: isHome ? "team" : "opponent" };
}

/** スコア表のセルが「実施されなかった最終回裏」に当たるか */
export function isUnplayedCell(
  unplayed: UnplayedFinalHalf | null,
  inning: number,
  side: InningScoreSide
): boolean {
  return unplayed !== null && unplayed.inning === inning && unplayed.side === side;
}
