/**
 * 対戦成績（対戦チーム別の通算成績）の集計ユーティリティ
 *
 * games テーブルの完了試合を opponent_name でグループ化して勝敗を集計する。
 * head_to_head_records テーブルは使わず、試合結果から直接算出する。
 */

import type { GameResult, GameType } from "@/types";
import { formatDateInput, getJstParts } from "@/lib/utils/datetime";

/** 対戦成績の集計元となる試合1件（getGameRecordsByOpponent の戻り値。result 入力済みの試合） */
export interface GameRecordRow {
  id: string;
  opponent_name: string;
  /** 試合日（DATE 型 "YYYY-MM-DD"） */
  game_date: string;
  game_type: GameType;
  /** result NOT NULL で取得するため非 null（status では絞らない） */
  result: GameResult;
  score_team: number | null;
  score_opponent: number | null;
  tournament_name: string | null;
}

/** 対戦チーム別成績に含まれる個別の試合 */
export interface OpponentGame {
  id: string;
  date: string;
  gameType: GameType;
  result: GameResult;
  scoreTeam: number | null;
  scoreOpponent: number | null;
  tournamentName?: string;
}

/** 対戦チーム1つ分の通算成績 */
export interface OpponentRecord {
  opponentName: string;
  wins: number;
  losses: number;
  draws: number;
  totalGames: number;
  /** 試合日の降順（取得順を維持） */
  games: OpponentGame[];
}

export interface WinLossSummary {
  wins: number;
  losses: number;
  draws: number;
}

/** 勝敗数を集計する */
export function summarizeResults(games: Array<{ result: GameResult }>): WinLossSummary {
  const summary: WinLossSummary = { wins: 0, losses: 0, draws: 0 };
  for (const g of games) {
    if (g.result === "win") summary.wins++;
    else if (g.result === "lose") summary.losses++;
    else summary.draws++;
  }
  return summary;
}

/**
 * 試合を対戦チーム名でグループ化し、対戦回数が多い順に並べる
 * （同数の場合は直近の対戦が新しい順、さらに同じならチーム名順）
 *
 * rows は試合日の降順で渡す前提（各チームの games もその順になる）。
 */
export function aggregateGamesByOpponent(rows: GameRecordRow[]): OpponentRecord[] {
  const byOpponent = new Map<string, OpponentRecord>();
  for (const row of rows) {
    // 前後の空白違いで別チーム扱いにならないよう正規化する
    const name = row.opponent_name.trim() || row.opponent_name;
    let record = byOpponent.get(name);
    if (!record) {
      record = { opponentName: name, wins: 0, losses: 0, draws: 0, totalGames: 0, games: [] };
      byOpponent.set(name, record);
    }
    if (row.result === "win") record.wins++;
    else if (row.result === "lose") record.losses++;
    else record.draws++;
    record.totalGames++;
    record.games.push({
      id: row.id,
      date: row.game_date,
      gameType: row.game_type,
      result: row.result,
      scoreTeam: row.score_team,
      scoreOpponent: row.score_opponent,
      tournamentName: row.tournament_name ?? undefined,
    });
  }
  return [...byOpponent.values()].sort(
    (a, b) =>
      b.totalGames - a.totalGames ||
      (b.games[0]?.date ?? "").localeCompare(a.games[0]?.date ?? "") ||
      a.opponentName.localeCompare(b.opponentName, "ja")
  );
}

/**
 * 勝率を ".XXX" 形式にする（引き分けは母数に含めない。勝敗が1つもなければ "-"）
 */
export function formatWinRate(wins: number, losses: number): string {
  const decided = wins + losses;
  if (decided === 0) return "-";
  return (wins / decided).toFixed(3).replace(/^0\./, ".");
}

/** 期間フィルター（通算 / 今シーズン / 今月） */
export type RecordPeriod = "all" | "season" | "month";

/**
 * 期間フィルターの日付範囲（"YYYY-MM-DD"、両端含む）を返す。通算は null
 *
 * game_date は DATE 型の文字列なので、範囲との文字列比較で絞り込める。
 * シーズンは 4月〜翌3月（ランキング画面と同じ定義）。JST 基準で判定する。
 */
export function getPeriodRange(
  period: RecordPeriod,
  now: Date = new Date()
): { start: string; end: string } | null {
  if (period === "all") return null;
  const { year, month } = getJstParts(now);
  if (period === "month") {
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return {
      start: formatDateInput(year, month - 1, 1),
      end: formatDateInput(year, month - 1, lastDay),
    };
  }
  const seasonYear = month < 4 ? year - 1 : year;
  return { start: `${seasonYear}-04-01`, end: `${seasonYear + 1}-03-31` };
}
