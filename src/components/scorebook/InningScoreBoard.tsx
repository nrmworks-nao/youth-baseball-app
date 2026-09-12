import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  normalizeInningScores,
  getUnplayedFinalHalf,
  isUnplayedCell,
} from "@/lib/utils/inning-scores";
import type { Game } from "@/types";

interface InningScoreBoardProps {
  game: Game;
  teamName: string;
  totalHits: number;
  totalErrors: number;
}

export default function InningScoreBoard({
  game,
  teamName,
  totalHits,
  totalErrors,
}: InningScoreBoardProps) {
  // 取得境界（queries/games.ts）で正規化済みだが、
  // 未正規化の経路から渡されても画面が落ちないよう防御的に正規化する
  const inningScores = normalizeInningScores(game.inning_scores);
  // 実施されなかった最終回裏（後攻がリードして裏の攻撃なし）は 0 ではなく「×」で表示する
  const unplayedHalf = getUnplayedFinalHalf(inningScores, game);

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">イニングスコアボード</CardTitle>
      </CardHeader>
      <CardContent className="px-2 pb-4">
        <div className="overflow-x-auto">
          <table className="w-full text-center text-xs">
            <thead>
              <tr className="border-b border-gray-200">
                <th
                  scope="col"
                  className="w-20 px-2 py-1.5 text-left font-medium text-gray-500"
                >
                  チーム
                </th>
                {inningScores.map((s) => (
                  <th
                    key={s.inning}
                    scope="col"
                    className="min-w-[24px] px-1 py-1.5 font-medium text-gray-500"
                  >
                    {s.inning}
                  </th>
                ))}
                <th
                  scope="col"
                  className="min-w-[28px] px-1 py-1.5 font-bold text-gray-700"
                >
                  R
                </th>
                <th
                  scope="col"
                  className="min-w-[28px] px-1 py-1.5 font-bold text-gray-700"
                >
                  H
                </th>
                <th
                  scope="col"
                  className="min-w-[28px] px-1 py-1.5 font-bold text-gray-700"
                >
                  E
                </th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-gray-100">
                <th
                  scope="row"
                  className="whitespace-nowrap px-2 py-1.5 text-left font-medium text-gray-700"
                >
                  {teamName}
                </th>
                {inningScores.map((s) =>
                  isUnplayedCell(unplayedHalf, s.inning, "team") ? (
                    <td key={s.inning} className="px-1 py-1.5 text-gray-400">
                      ×
                    </td>
                  ) : (
                    <td key={s.inning} className="px-1 py-1.5 text-gray-900">
                      {s.score_team}
                    </td>
                  )
                )}
                <td className="px-1 py-1.5 font-bold text-gray-900">
                  {game.score_team ??
                    inningScores.reduce((sum, s) => sum + s.score_team, 0)}
                </td>
                <td className="px-1 py-1.5 text-gray-700">{totalHits}</td>
                <td className="px-1 py-1.5 text-gray-700">{totalErrors}</td>
              </tr>
              <tr>
                <th
                  scope="row"
                  className="whitespace-nowrap px-2 py-1.5 text-left font-medium text-gray-700"
                >
                  {game.opponent_name}
                </th>
                {inningScores.map((s) =>
                  isUnplayedCell(unplayedHalf, s.inning, "opponent") ? (
                    <td key={s.inning} className="px-1 py-1.5 text-gray-400">
                      ×
                    </td>
                  ) : (
                    <td key={s.inning} className="px-1 py-1.5 text-gray-900">
                      {s.score_opponent}
                    </td>
                  )
                )}
                <td className="px-1 py-1.5 font-bold text-gray-900">
                  {game.score_opponent ??
                    inningScores.reduce((sum, s) => sum + s.score_opponent, 0)}
                </td>
                <td className="px-1 py-1.5 text-gray-700">-</td>
                <td className="px-1 py-1.5 text-gray-700">-</td>
              </tr>
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
