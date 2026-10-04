"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import {
  normalizeInningScores,
  getUnplayedFinalHalf,
  isUnplayedCell,
} from "@/lib/utils/inning-scores";
import {
  getPlayResultDisplayLabel,
  WILD_PITCH_RUN_DISPLAY_LABEL,
} from "@/lib/constants/baseball";
import { isRunnerScoredOnPlay } from "@/lib/scorebook/game-engine";
import type { InningScore } from "@/types";

// ============================================================
// 型定義
// ============================================================

interface PlayerRow {
  id: string;
  name: string;
  number: number;
}

interface RunnerSnapshot {
  first: string | null;
  second: string | null;
  third: string | null;
}

interface PlayRow {
  id?: string;
  inning: number;
  inning_half: string;
  play_number: number;
  batter_id: string;
  play_result: string;
  rbis: number;
  /** 相手打席（自チーム守備時の記録）。batter_id は自チーム投手のプレースホルダなので表示しない */
  is_opponent_play?: boolean | null;
  runners_before: RunnerSnapshot;
  runners_after: RunnerSnapshot;
}

/**
 * /api/public/games/[gameId] が返す game_play_by_play の行（DB の列名そのまま。half / result / rbi）
 * 列名の対応は src/lib/supabase/queries/scorebook-live.ts の rowToPlayByPlay と同じ
 */
interface PlayApiRow {
  id?: string;
  inning: number;
  half: string;
  play_number: number;
  batter_id: string;
  result: string;
  rbi: number | null;
  is_opponent_play?: boolean | null;
  runners_before: RunnerSnapshot | null;
  runners_after: RunnerSnapshot | null;
}

const EMPTY_RUNNERS: RunnerSnapshot = { first: null, second: null, third: null };

function toPlayRow(row: PlayApiRow): PlayRow {
  return {
    id: row.id,
    inning: row.inning,
    inning_half: row.half,
    play_number: row.play_number,
    batter_id: row.batter_id,
    play_result: row.result,
    rbis: row.rbi ?? 0,
    is_opponent_play: row.is_opponent_play,
    runners_before: row.runners_before ?? EMPTY_RUNNERS,
    runners_after: row.runners_after ?? EMPTY_RUNNERS,
  };
}

interface LineupRow {
  player_id: string;
  batting_order: number | null;
  players: PlayerRow | null;
}

interface PublicGameData {
  game: {
    id: string;
    opponent_name: string;
    game_date: string;
    score_team: number | null;
    score_opponent: number | null;
    status: string | null;
    /** normalizeInningScores で正規化済み */
    inning_scores: InningScore[];
    total_innings: number | null;
    is_home: boolean | null;
    team_id: string;
  };
  team: {
    id: string;
    name: string;
    region: string | null;
    logo_url: string | null;
  } | null;
  lineups: LineupRow[];
  plays: PlayRow[];
}

/**
 * /api/public/games/[gameId] の生レスポンス
 * inning_scores は旧形式（オブジェクト）が混在するため unknown で受ける。plays は DB の列名のまま届く
 */
type PublicGameApiResponse = Omit<PublicGameData, "game" | "plays"> & {
  game: Omit<PublicGameData["game"], "inning_scores"> & {
    inning_scores: unknown;
  };
  plays: PlayApiRow[];
};

// ============================================================
// ヘルパー
// ============================================================

const INNING_HALF_LABEL: Record<string, string> = { top: "表", bottom: "裏" };

/** 打席が継続するプレー（盗塁・盗塁死・暴投進塁は走者、相手投手交代は特殊プレー）。現在の打者の判定に使わない */
const AT_BAT_CONTINUING_RESULTS = new Set([
  "stolen_base",
  "caught_stealing",
  "wild_pitch_advance",
  "opponent_pitcher_change",
]);

function getCurrentInningLabel(inningScores: InningScore[]): string {
  if (inningScores.length === 0) return "";
  const lastInning = inningScores[inningScores.length - 1];
  return `${lastInning.inning}回`;
}

function getCurrentBatter(
  plays: PlayRow[],
  lineups: LineupRow[]
): string {
  const lastPlay = [...plays]
    .reverse()
    .find((p) => !AT_BAT_CONTINUING_RESULTS.has(p.play_result));
  if (!lastPlay) return "---";
  const lineup = lineups.find((l) => l.player_id === lastPlay.batter_id);
  const playerName = lineup?.players?.name ?? "不明";
  const playerNumber = lineup?.players?.number;
  return playerNumber !== undefined ? `#${playerNumber} ${playerName}` : playerName;
}

function getRunnerDesc(runners: PlayRow["runners_before"]): string {
  const parts: string[] = [];
  if (runners.first) parts.push("1塁");
  if (runners.second) parts.push("2塁");
  if (runners.third) parts.push("3塁");
  if (parts.length === 0) return "走者なし";
  return parts.join("・") + " (走者あり)";
}

// ============================================================
// コンポーネント
// ============================================================

interface LiveGameContentProps {
  gameId: string;
}

export default function LiveGameContent({ gameId }: LiveGameContentProps) {
  const router = useRouter();
  const [data, setData] = useState<PublicGameData | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    try {
      const res = await fetch(`/api/public/games/${gameId}`, { cache: "no-store" });
      if (!res.ok) {
        setFetchError("試合データが見つかりません");
        return;
      }
      const json = (await res.json()) as PublicGameApiResponse;
      // 取得境界で inning_scores を正規化する（旧形式のオブジェクトが混在するため）
      setData({
        ...json,
        game: {
          ...json.game,
          inning_scores: normalizeInningScores(json.game.inning_scores),
        },
        // DB の列名（half / result / rbi）を表示用の名前にそろえる
        plays: (json.plays ?? []).map(toPlayRow),
      });
      setLastUpdated(new Date());

      // 試合終了なら結果ページへ遷移
      if (json.game.status === "completed") {
        router.push(`/public/games/${gameId}`);
      }
    } catch {
      setFetchError("データの取得に失敗しました");
    }
  }, [gameId, router]);

  useEffect(() => {
    void fetchData();
    const interval = setInterval(() => void fetchData(), 30000);
    return () => clearInterval(interval);
  }, [fetchData]);

  if (fetchError) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <p className="text-sm text-gray-500">{fetchError}</p>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <p className="text-sm text-gray-500">読み込み中...</p>
      </div>
    );
  }

  const { game, team, lineups } = data;
  // 相手打席（守備時の記録）は batter_id が自チーム投手のプレースホルダなので表示しない
  const plays = data.plays.filter((p) => !p.is_opponent_play);
  const inningScores = game.inning_scores;
  // 実施されなかった最終回裏（後攻がリードして裏の攻撃なし）は 0 ではなく「×」で表示する
  const unplayedHalf = getUnplayedFinalHalf(inningScores, game);
  const recentPlays = plays.slice(-5).reverse();
  const currentBatter = getCurrentBatter(plays, lineups);
  const lastPlay = plays[plays.length - 1];
  const runnerDesc = lastPlay ? getRunnerDesc(lastPlay.runners_before) : "---";
  const currentInningLabel = getCurrentInningLabel(inningScores);
  const teamName = team?.name ?? "自チーム";

  return (
    <div className="min-h-screen bg-gray-50">
      {/* ヘッダー */}
      <div className="bg-green-700 px-4 py-4 text-white">
        <div className="mx-auto max-w-md">
          <p className="text-xs opacity-80">試合速報</p>
          <h1 className="mt-0.5 text-base font-bold">
            {teamName} vs {game.opponent_name}
          </h1>
          <div className="mt-2 flex items-center gap-3">
            <span className="rounded-full bg-green-600 px-2 py-0.5 text-xs font-medium">
              {currentInningLabel}
            </span>
            <span className="text-2xl font-bold">
              {game.score_team ?? 0} - {game.score_opponent ?? 0}
            </span>
            <span className="text-xs opacity-80">試合中</span>
          </div>
          {lastUpdated && (
            <p className="mt-1 text-[10px] opacity-60">
              更新: {lastUpdated.toLocaleTimeString("ja-JP")} / 30秒ごとに自動更新
            </p>
          )}
        </div>
      </div>

      <div className="mx-auto max-w-md space-y-4 p-4">
        {/* イニングスコアボード */}
        {inningScores.length > 0 && (
          <Card>
            <CardContent className="px-2 py-3">
              <div className="overflow-x-auto">
                <table className="w-full text-center text-xs">
                  <thead>
                    <tr className="border-b border-gray-200">
                      <th scope="col" className="px-2 py-1 text-left text-gray-500"></th>
                      {inningScores.map((s) => (
                        <th key={s.inning} scope="col" className="min-w-[22px] px-1 py-1 text-gray-500">
                          {s.inning}
                        </th>
                      ))}
                      <th scope="col" className="px-1 py-1 font-bold text-gray-700">計</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-b border-gray-100">
                      <th scope="row" className="px-2 py-1 text-left font-medium text-gray-700">自</th>
                      {inningScores.map((s) =>
                        isUnplayedCell(unplayedHalf, s.inning, "team") ? (
                          <td key={s.inning} className="px-1 py-1 text-gray-400">
                            ×
                          </td>
                        ) : (
                          <td key={s.inning} className="px-1 py-1">
                            {s.score_team}
                          </td>
                        )
                      )}
                      <td className="px-1 py-1 font-bold">
                        {game.score_team ?? inningScores.reduce((sum, s) => sum + s.score_team, 0)}
                      </td>
                    </tr>
                    <tr>
                      <th scope="row" className="px-2 py-1 text-left font-medium text-gray-700">相</th>
                      {inningScores.map((s) =>
                        isUnplayedCell(unplayedHalf, s.inning, "opponent") ? (
                          <td key={s.inning} className="px-1 py-1 text-gray-400">
                            ×
                          </td>
                        ) : (
                          <td key={s.inning} className="px-1 py-1">
                            {s.score_opponent}
                          </td>
                        )
                      )}
                      <td className="px-1 py-1 font-bold">
                        {game.score_opponent ?? inningScores.reduce((sum, s) => sum + s.score_opponent, 0)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}

        {/* 現在の状況 */}
        <Card>
          <CardContent className="p-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="text-gray-500">現在の打者</span>
                <span className="font-medium text-gray-900">{currentBatter}</span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-gray-500">走者</span>
                <span className="text-gray-700">{runnerDesc}</span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* 直近のプレー */}
        {recentPlays.length > 0 && (
          <Card>
            <CardContent className="p-4">
              <p className="mb-2 text-xs font-medium text-gray-500">直近のプレー</p>
              <div className="space-y-1.5">
                {recentPlays.map((play, idx) => {
                  const lineup = lineups.find((l) => l.player_id === play.batter_id);
                  const name = lineup?.players?.name ?? "不明";
                  // 暴投による進塁は batter_id が走者。「{走者名} 暴投で進塁」（生還時は「暴投で生還」）と表示する
                  const isWildPitch = play.play_result === "wild_pitch_advance";
                  const resultLabel =
                    isWildPitch && isRunnerScoredOnPlay(play)
                      ? WILD_PITCH_RUN_DISPLAY_LABEL
                      : getPlayResultDisplayLabel(play.play_result);
                  const halfLabel = INNING_HALF_LABEL[play.inning_half] ?? play.inning_half;

                  return (
                    <div key={play.id ?? idx} className="flex items-start gap-2 text-xs">
                      <span className="min-w-[44px] text-gray-400">
                        {play.inning}回{halfLabel}
                      </span>
                      <span className="text-gray-700">
                        {isWildPitch ? `${name} ${resultLabel}` : `${name} → ${resultLabel}`}
                        {play.rbis > 0 && (
                          <span className="ml-1 text-green-600">({play.rbis}点)</span>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        )}

        <p className="text-center text-[10px] text-gray-400">
          このページは試合終了後に自動で結果ページへ移動します
        </p>
      </div>
    </div>
  );
}
