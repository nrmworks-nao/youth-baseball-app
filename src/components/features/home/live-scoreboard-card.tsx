"use client";

import Link from "next/link";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { BSOIndicator } from "@/components/features/scorebook/bso-indicator";
import { formatJstDateShort, formatTimeHm } from "@/lib/utils/datetime";
import { getGameTypeLabel, getGameTypeVariant } from "@/lib/constants/game-labels";
import type { LiveGameSummary } from "@/lib/supabase/queries/games";
import type { LiveScoreboard, LiveScoreboardPlayer } from "@/lib/scorebook/live-scoreboard";
import type { InningScore } from "@/types";
import type { InningHalf } from "@/types/scorebook";

const INNING_HALF_LABEL: Record<InningHalf, string> = { top: "表", bottom: "裏" };

type ScoreSide = "team" | "opponent";

/** スコア表の行ラベル（チーム名の先頭1文字。狭い画面でも列幅を抑えるため） */
function shortTeamLabel(name: string): string {
  return Array.from(name.trim())[0] ?? "-";
}

function formatPlayer(player: LiveScoreboardPlayer): string {
  return player.number != null ? `#${player.number} ${player.name}` : player.name;
}

/** 打者の表示（「3番 #10 山田 太郎」。打順・背番号が不明ならその部分を出さない） */
function formatBatter(
  battingOrder: number | null,
  number: number | null,
  name: string
): string {
  const order = battingOrder != null ? `${battingOrder}番 ` : "";
  return `${order}${formatPlayer({ name, number })}`;
}

// ============================================================
// イニング別スコア表（公開ライブ速報ページと同じ形式）
// ============================================================

interface InningScoreTableProps {
  inningScores: InningScore[];
  teamName: string;
  opponentName: string;
  scoreTeam: number;
  scoreOpponent: number;
  /** まだ攻撃が始まっていない側（表の進行中は後攻側）。そのイニングのセルは空欄にする */
  pending: { inning: number; side: ScoreSide } | null;
}

function InningScoreTable({
  inningScores,
  teamName,
  opponentName,
  scoreTeam,
  scoreOpponent,
  pending,
}: InningScoreTableProps) {
  const renderCell = (score: InningScore, side: ScoreSide) => {
    const isPending =
      pending !== null && pending.inning === score.inning && pending.side === side;
    return (
      <td key={score.inning} className="px-1 py-1">
        {isPending ? "" : side === "team" ? score.score_team : score.score_opponent}
      </td>
    );
  };

  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
      <table className="w-full text-center text-xs">
        <thead>
          <tr className="border-b border-gray-200">
            <th scope="col" className="px-2 py-1 text-left text-gray-500"></th>
            {inningScores.map((s) => (
              <th key={s.inning} scope="col" className="min-w-[22px] px-1 py-1 text-gray-500">
                {s.inning}
              </th>
            ))}
            <th scope="col" className="px-2 py-1 font-bold text-gray-700">
              計
            </th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-gray-100">
            <th
              scope="row"
              aria-label={teamName}
              className="px-2 py-1 text-left font-medium text-gray-700"
            >
              {shortTeamLabel(teamName)}
            </th>
            {inningScores.map((s) => renderCell(s, "team"))}
            <td className="px-2 py-1 font-bold">{scoreTeam}</td>
          </tr>
          <tr>
            <th
              scope="row"
              aria-label={opponentName}
              className="px-2 py-1 text-left font-medium text-gray-700"
            >
              {shortTeamLabel(opponentName)}
            </th>
            {inningScores.map((s) => renderCell(s, "opponent"))}
            <td className="px-2 py-1 font-bold">{scoreOpponent}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

// ============================================================
// ライブスコアボードカード（ホーム画面の「試合中」）
// ============================================================

export interface LiveScoreboardCardProps {
  game: LiveGameSummary;
  /** プレー記録から組み立てた表示内容。取得に失敗した場合は null（スコアのみ表示する） */
  board: LiveScoreboard | null;
  teamName: string;
  /** ライブ入力を続けられる（スコアブック管理権限あり）。なければ試合詳細へ案内する */
  canContinue: boolean;
}

export function LiveScoreboardCard({ game, board, teamName, canContinue }: LiveScoreboardCardProps) {
  const scoreTeam = board?.scoreTeam ?? game.score_team ?? 0;
  const scoreOpponent = board?.scoreOpponent ?? game.score_opponent ?? 0;
  // 表の進行中は後攻（is_home なら自チーム）の裏がまだ始まっていないので、そのセルは空欄にする
  const isHome = game.is_home ?? false;
  const pending =
    board !== null && board.half === "top"
      ? { inning: board.inning, side: (isHome ? "team" : "opponent") as ScoreSide }
      : null;
  const showPitcher = board !== null && (board.pitcher !== null || board.pitchCount > 0);

  return (
    <Card className="border-green-300 lg:col-span-full">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-green-500"
            aria-hidden="true"
          />
          <CardTitle className="text-green-700">試合中</CardTitle>
          <Badge variant={getGameTypeVariant(game.game_type)}>
            {getGameTypeLabel(game.game_type)}
          </Badge>
          <span className="text-xs text-gray-500">
            {formatJstDateShort(game.game_date)}
            {game.start_time && ` ${formatTimeHm(game.start_time)}`}
          </span>
        </div>
      </CardHeader>
      <CardContent>
        <div className="rounded-lg border border-green-100 bg-green-50/50 p-3">
          <p className="truncate text-sm font-medium text-gray-900">
            {teamName} vs {game.opponent_name}
          </p>
          <div className="mt-1 flex items-center justify-center gap-3">
            <span className="text-3xl font-bold text-gray-900">{scoreTeam}</span>
            <span className="text-lg font-bold text-gray-400">-</span>
            <span className="text-3xl font-bold text-gray-900">{scoreOpponent}</span>
          </div>

          {board && (
            <>
              {/* イニング別スコア */}
              {board.inningScores.length > 0 && (
                <div className="mt-2">
                  <InningScoreTable
                    inningScores={board.inningScores}
                    teamName={teamName}
                    opponentName={game.opponent_name}
                    scoreTeam={scoreTeam}
                    scoreOpponent={scoreOpponent}
                    pending={pending}
                  />
                </div>
              )}

              {/* 現在の状況（イニング・攻守・BSO） */}
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <span className="shrink-0 text-sm font-bold text-gray-900">
                  {board.inning}回{INNING_HALF_LABEL[board.half]}
                </span>
                <span
                  role="status"
                  aria-label={
                    board.teamBatting
                      ? "自チームの攻撃中"
                      : `${game.opponent_name}の攻撃中（守備中）`
                  }
                  className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${
                    board.teamBatting ? "bg-red-100 text-red-600" : "bg-blue-100 text-blue-600"
                  }`}
                >
                  {board.teamBatting ? "攻撃中" : "守備中"}
                </span>
                <BSOIndicator balls={board.balls} strikes={board.strikes} outs={board.outs} />
              </div>

              {/* 打者・投手 */}
              {(board.batter || showPitcher) && (
                <dl className="mt-3 space-y-1 text-sm">
                  {board.batter && (
                    <div className="flex items-baseline gap-2">
                      <dt className="w-10 shrink-0 text-xs text-gray-500">打者</dt>
                      <dd className="min-w-0 truncate font-medium text-gray-900">
                        {formatBatter(
                          board.batter.battingOrder,
                          board.batter.number,
                          board.batter.name
                        )}
                      </dd>
                    </div>
                  )}
                  {showPitcher && (
                    <div className="flex items-baseline gap-2">
                      <dt className="w-10 shrink-0 text-xs text-gray-500">投手</dt>
                      <dd className="flex min-w-0 flex-wrap items-baseline gap-x-3">
                        <span className="truncate font-medium text-gray-900">
                          {board.pitcher ? formatPlayer(board.pitcher) : "未設定"}
                        </span>
                        <span className="text-xs text-gray-500">
                          投球数{" "}
                          <span className="text-sm font-bold text-gray-900">{board.pitchCount}</span>
                        </span>
                      </dd>
                    </div>
                  )}
                </dl>
              )}

              {/* 直近のプレー（自チームの打席、新しい順） */}
              {board.recentPlays.length > 0 && (
                <div className="mt-3">
                  <p className="text-xs font-medium text-gray-500">直近のプレー</p>
                  <ul className="mt-1 space-y-1">
                    {board.recentPlays.map((play) => (
                      <li key={play.id} className="flex items-start gap-2 text-xs">
                        <span className="min-w-[44px] shrink-0 text-gray-400">
                          {play.inning}回{INNING_HALF_LABEL[play.half]}
                        </span>
                        <span className="min-w-0 text-gray-700">
                          {play.batterName ? (
                            <>
                              {formatBatter(play.battingOrder, play.batterNumber, play.batterName)}
                              {/* 走者のプレー（暴投による進塁）は「{走者名} 暴投で進塁」の形にする */}
                              {play.isRunnerAdvance ? ` ${play.label}` : ` → ${play.label}`}
                            </>
                          ) : (
                            play.label
                          )}
                          {play.rbis > 0 && (
                            <span className="ml-1 text-green-600">({play.rbis}点)</span>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}

          <Link
            href={canContinue ? `/games/${game.id}/live` : `/games/${game.id}`}
            className={`mt-3 flex min-h-[44px] w-full items-center justify-center rounded-lg text-sm font-bold transition-colors ${
              canContinue
                ? "bg-green-600 text-white hover:bg-green-700"
                : "border border-green-600 bg-white text-green-700 hover:bg-green-50"
            }`}
          >
            {canContinue ? "試合を続ける" : "試合詳細を見る"}
          </Link>
          <p className="mt-2 text-center text-[10px] text-gray-400">30秒ごとに自動更新</p>
        </div>
      </CardContent>
    </Card>
  );
}
