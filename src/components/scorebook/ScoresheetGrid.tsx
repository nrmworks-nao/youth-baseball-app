"use client";

import DiamondCell from "./DiamondCell";
import type { GameLineup } from "@/types";
import type { PlayByPlay } from "@/types/scorebook";
import { PLAY_RESULTS } from "@/lib/constants/baseball";

interface ScoresheetGridProps {
  lineup: GameLineup[];
  plays: PlayByPlay[];
  totalInnings: number;
}

const WALK_RESULTS = ["walk", "intentional_walk", "hit_by_pitch"] as const;
type WalkResult = (typeof WALK_RESULTS)[number];

function isWalkResult(result: string): result is WalkResult {
  return (WALK_RESULTS as readonly string[]).includes(result);
}

function EmptyDiamond({ size }: { size: number }) {
  const h = size * 1.2;
  const cx = size / 2;
  const cy = h / 2;
  const r = size * 0.38;

  return (
    <svg
      width={size}
      height={h}
      viewBox={`0 0 ${size} ${h}`}
      xmlns="http://www.w3.org/2000/svg"
    >
      <polygon
        points={`${cx},${cy + r} ${cx + r},${cy} ${cx},${cy - r} ${cx - r},${cy}`}
        fill="transparent"
        stroke="#D1D5DB"
        strokeWidth={0.5}
      />
    </svg>
  );
}

export default function ScoresheetGrid({
  lineup,
  plays,
  totalInnings,
}: ScoresheetGridProps) {
  // スターター打順でソート（batting_order が null/undefined のものは末尾）
  const sortedLineup = [...lineup]
    .filter((l) => l.batting_order != null)
    .sort((a, b) => (a.batting_order ?? 99) - (b.batting_order ?? 99));

  // イニング一覧
  const innings = Array.from({ length: totalInnings }, (_, i) => i + 1);

  // plays をインデックス化: batter_id → inning → PlayByPlay（最初の打席のみ）
  // stolen_base / caught_stealing（走者のプレー）・opponent_pitcher_change（特殊プレー）はスキップ
  const playMap = new Map<string, Map<number, PlayByPlay>>();

  for (const play of plays) {
    if (
      play.play_result === "stolen_base" ||
      play.play_result === "caught_stealing" ||
      play.play_result === "opponent_pitcher_change"
    ) {
      continue;
    }
    const batterMap = playMap.get(play.batter_id) ?? new Map<number, PlayByPlay>();
    // 同一イニングに同じ打者が2打席以上ある場合は最初を使用
    if (!batterMap.has(play.inning)) {
      batterMap.set(play.inning, play);
    }
    playMap.set(play.batter_id, batterMap);
  }

  // モバイルサイズ判定（単純にデフォルトサイズ使用、CSS側でレスポンシブ対応）
  const cellSize = 52;

  return (
    <div className="overflow-x-auto">
      <table className="scoresheet-grid border-collapse text-xs">
        <thead>
          <tr>
            <th
              scope="col"
              className="sticky left-0 z-10 min-w-[80px] border border-gray-300 bg-white px-1 py-1 text-left text-xs font-medium text-gray-600"
            >
              選手
            </th>
            {innings.map((inning) => (
              <th
                key={inning}
                scope="col"
                className="sticky top-0 z-10 min-w-[56px] border border-gray-300 bg-white px-0.5 py-1 text-center text-xs font-medium text-gray-600"
              >
                {inning}回
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sortedLineup.map((player) => {
            const playerInfo = player.players;
            const batterPlayMap = playMap.get(player.player_id);

            const displayName = playerInfo?.name ?? "不明";

            return (
              <tr key={player.player_id}>
                <td className="sticky left-0 z-10 min-w-[80px] border border-gray-300 bg-white px-1 py-1">
                  <div className="flex flex-col gap-0.5">
                    <span className="font-medium text-gray-900">
                      {player.batting_order}.{" "}
                      <span className="text-xs">{displayName}</span>
                    </span>
                    {(player.game_number ?? playerInfo?.number) != null && (
                      <span className="text-[10px] text-gray-400">
                        #{player.game_number ?? playerInfo?.number}
                      </span>
                    )}
                    {playerInfo?.position && (
                      <span className="text-[10px] text-gray-400">
                        {playerInfo.position}
                      </span>
                    )}
                  </div>
                </td>
                {innings.map((inning) => {
                  const play = batterPlayMap?.get(inning);

                  if (!play) {
                    return (
                      <td
                        key={inning}
                        className="diamond-cell border border-gray-200 p-0.5"
                        aria-label={`${inning}回 未打席`}
                      >
                        <EmptyDiamond size={cellSize} />
                      </td>
                    );
                  }

                  const resultInfo =
                    PLAY_RESULTS[play.play_result as keyof typeof PLAY_RESULTS];
                  const bases = resultInfo?.bases ?? 0;
                  // homerun のみ scored=true（全塁到達）
                  const scored = play.play_result === "homerun";
                  const isWalk = isWalkResult(play.play_result);
                  const isError =
                    play.play_result === "error" || play.error_by != null;

                  return (
                    <td
                      key={inning}
                      className="diamond-cell border border-gray-200 p-0.5"
                      aria-label={`${inning}回 ${PLAY_RESULTS[play.play_result as keyof typeof PLAY_RESULTS]?.label ?? play.play_result}`}
                    >
                      <DiamondCell
                        result={play.play_result}
                        fieldingSequence={play.fielding_sequence}
                        basesReached={bases}
                        scored={scored}
                        rbi={play.rbis}
                        balls={play.balls_before}
                        strikes={play.strikes_before}
                        isError={isError}
                        isWalk={isWalk}
                        size={cellSize}
                      />
                    </td>
                  );
                })}
              </tr>
            );
          })}
          {sortedLineup.length === 0 && (
            <tr>
              <td
                colSpan={innings.length + 1}
                className="border border-gray-200 py-6 text-center text-xs text-gray-400"
              >
                ラインナップデータがありません
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
