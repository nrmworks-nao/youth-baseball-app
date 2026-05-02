import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { PlayerGameStats } from "@/types";

interface PitcherStatsPanelProps {
  stats: PlayerGameStats[];
}

function formatInningsPitched(inningsPitched: number): string {
  const full = Math.floor(inningsPitched);
  const frac = inningsPitched - full;
  if (frac === 0) return `${full}`;
  if (frac < 0.4) return `${full}⅓`;
  return `${full}⅔`;
}

export default function PitcherStatsPanel({ stats }: PitcherStatsPanelProps) {
  const pitcherStats = stats.filter(
    (s) => s.innings_pitched > 0 || s.pitches_thrown > 0
  );

  if (pitcherStats.length === 0) return null;

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">投手成績</CardTitle>
      </CardHeader>
      <CardContent className="px-2 pb-4">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-gray-200">
                <th
                  scope="col"
                  className="px-2 py-1.5 text-left font-medium text-gray-500"
                >
                  投手
                </th>
                <th
                  scope="col"
                  className="px-1 py-1.5 text-center font-medium text-gray-500"
                >
                  投球回
                </th>
                <th
                  scope="col"
                  className="px-1 py-1.5 text-center font-medium text-gray-500"
                >
                  投球数
                </th>
                <th
                  scope="col"
                  className="px-1 py-1.5 text-center font-medium text-gray-500"
                >
                  被安打
                </th>
                <th
                  scope="col"
                  className="px-1 py-1.5 text-center font-medium text-gray-500"
                >
                  自責点
                </th>
                <th
                  scope="col"
                  className="px-1 py-1.5 text-center font-medium text-gray-500"
                >
                  四球
                </th>
                <th
                  scope="col"
                  className="px-1 py-1.5 text-center font-medium text-gray-500"
                >
                  奪三振
                </th>
                <th
                  scope="col"
                  className="px-1 py-1.5 text-center font-medium text-gray-500"
                >
                  防御率
                </th>
              </tr>
            </thead>
            <tbody>
              {pitcherStats.map((s) => {
                const era =
                  s.innings_pitched > 0
                    ? ((s.earned_runs / s.innings_pitched) * 9).toFixed(2)
                    : "---";

                const playerName = s.players?.name ?? "不明";
                const playerNumber = s.players?.number;

                return (
                  <tr key={s.player_id} className="border-b border-gray-50">
                    <td className="px-2 py-1.5">
                      <span className="font-medium text-gray-900">
                        {playerName}
                      </span>
                      {playerNumber != null && (
                        <span className="ml-1 text-gray-400">
                          #{playerNumber}
                        </span>
                      )}
                      {s.is_winning_pitcher && (
                        <span className="ml-1 text-green-600">(勝)</span>
                      )}
                      {s.is_losing_pitcher && (
                        <span className="ml-1 text-red-600">(敗)</span>
                      )}
                    </td>
                    <td className="px-1 py-1.5 text-center">
                      {formatInningsPitched(s.innings_pitched)}
                    </td>
                    <td className="px-1 py-1.5 text-center">
                      {s.pitches_thrown}
                    </td>
                    <td className="px-1 py-1.5 text-center">
                      {s.hits_allowed}
                    </td>
                    <td className="px-1 py-1.5 text-center">
                      {s.earned_runs}
                    </td>
                    <td className="px-1 py-1.5 text-center">
                      {s.walks_allowed}
                    </td>
                    <td className="px-1 py-1.5 text-center">
                      {s.strikeouts_pitched}
                    </td>
                    <td className="px-1 py-1.5 text-center font-medium text-blue-700">
                      {era}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
