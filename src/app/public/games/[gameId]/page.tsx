import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import ShareButtons from "./share-buttons";
import ScoresheetGrid from "@/components/scorebook/ScoresheetGrid";
import ScoresheetLegend from "@/components/scorebook/ScoresheetLegend";
import type { GameLineup, InningScore } from "@/types";
import type { PlayByPlay, PlayResult, InningHalf } from "@/types/scorebook";
import {
  formatInningsPitched,
  calcBattingAverage,
  formatRate3,
} from "@/lib/utils/baseball";
import {
  normalizeInningScores,
  getUnplayedFinalHalf,
  isUnplayedCell,
} from "@/lib/utils/inning-scores";
import { getGameTypeLabel } from "@/lib/constants/game-labels";

// ============================================================
// 型定義
// ============================================================

interface PlayerRow {
  id: string;
  name: string;
  number: number;
}

interface LineupRow {
  player_id: string;
  batting_order: number | null;
  players: PlayerRow | null;
}

interface StatRow {
  player_id: string;
  at_bats: number;
  hits: number;
  rbis: number;
  walks: number;
  strikeouts: number;
  innings_pitched: number;
  pitches_thrown: number;
  hits_allowed: number;
  earned_runs: number;
  walks_allowed: number;
  strikeouts_pitched: number;
  is_winning_pitcher: boolean;
  is_losing_pitcher: boolean;
  players: PlayerRow | null;
}

interface PublicGameData {
  game: {
    id: string;
    opponent_name: string;
    game_date: string;
    result: string | null;
    score_team: number | null;
    score_opponent: number | null;
    game_type: string;
    status: string | null;
    is_home: boolean | null;
    /** normalizeInningScores で正規化済み */
    inning_scores: InningScore[];
    total_innings: number | null;
    team_id: string;
  };
  team: {
    id: string;
    name: string;
    region: string | null;
    logo_url: string | null;
  } | null;
  lineups: LineupRow[];
  stats: StatRow[];
  plays: Array<{
    inning: number;
    half: string;
    result: string;
    batter_id: string;
    batting_order: number;
    rbi: number;
    error_by: string | null;
    fielding_sequence: string | null;
    result_detail: string | null;
    balls: number;
    strikes: number;
    /** 相手チームの打席（守備時の記録）。列が未適用の環境では undefined */
    is_opponent_play?: boolean | null;
  }>;
  showPlayerNames?: boolean;
}

/**
 * /api/public/games/[gameId] の生レスポンス
 * inning_scores は旧形式（オブジェクト）が混在するため unknown で受ける
 */
type PublicGameApiResponse = Omit<PublicGameData, "game"> & {
  game: Omit<PublicGameData["game"], "inning_scores"> & {
    inning_scores: unknown;
  };
};

// ============================================================
// ヘルパー
// ============================================================

const RESULT_LABEL: Record<string, { label: string; color: string }> = {
  win: { label: "勝ち", color: "text-green-700" },
  lose: { label: "負け", color: "text-red-700" },
  draw: { label: "引分", color: "text-gray-700" },
};

async function fetchGameData(gameId: string): Promise<PublicGameData | null> {
  // サーバーサイドでは絶対URLが必要
  const baseUrl =
    process.env.NEXT_PUBLIC_SITE_URL ??
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000");

  try {
    const res = await fetch(`${baseUrl}/api/public/games/${gameId}`, {
      cache: "no-store",
    });
    if (!res.ok) return null;
    const json = (await res.json()) as PublicGameApiResponse;
    // 取得境界で inning_scores を正規化する（旧形式のオブジェクトが混在するため）
    return {
      ...json,
      game: {
        ...json.game,
        inning_scores: normalizeInningScores(json.game.inning_scores),
      },
    };
  } catch {
    return null;
  }
}

// ============================================================
// OGP メタデータ
// ============================================================

export async function generateMetadata({
  params,
}: {
  params: Promise<{ gameId: string }>;
}): Promise<Metadata> {
  const { gameId } = await params;
  const data = await fetchGameData(gameId);

  if (!data) return { title: "試合結果" };

  const { game, team } = data;
  const teamName = team?.name ?? "チーム";
  const resultLabel =
    game.result ? (RESULT_LABEL[game.result]?.label ?? game.result) : "";
  const scoreTeam = game.score_team ?? 0;
  const scoreOpponent = game.score_opponent ?? 0;

  return {
    title: `${teamName} vs ${game.opponent_name} - 試合結果`,
    description: `${scoreTeam} - ${scoreOpponent}${resultLabel ? ` (${resultLabel})` : ""}`,
    openGraph: {
      title: `${teamName} vs ${game.opponent_name}`,
      description: `${scoreTeam} - ${scoreOpponent}`,
    },
  };
}

// ============================================================
// ページ（Server Component）
// ============================================================

export default async function PublicGameResultPage({
  params,
}: {
  params: Promise<{ gameId: string }>;
}) {
  const { gameId } = await params;
  const data = await fetchGameData(gameId);

  if (!data) notFound();

  const { game, team, lineups, stats, showPlayerNames } = data;
  // 相手打席（守備時の記録）は自チームの打撃表示に含めない
  const plays = data.plays.filter((p) => !p.is_opponent_play);
  const teamName = team?.name ?? "自チーム";
  const inningScores = game.inning_scores;
  // 実施されなかった最終回裏（後攻がリードして裏の攻撃なし）は 0 ではなく「×」で表示する
  const unplayedHalf = getUnplayedFinalHalf(inningScores, game);

  // show_player_names 設定に応じて選手名を表示制御
  const displayName = (player: { name: string; number: number } | null): string => {
    if (!player) return "不明";
    return showPlayerNames !== false ? player.name : `#${player.number}`;
  };

  const resultConfig = game.result ? RESULT_LABEL[game.result] : null;

  // 打撃成績（stats 優先）
  const battingStats = stats
    .filter((s) => s.at_bats > 0 || s.hits > 0 || s.walks > 0)
    .map((s) => {
      const batting_order =
        lineups.find((l) => l.player_id === s.player_id)?.batting_order ?? 99;
      return { ...s, batting_order };
    })
    .sort((a, b) => a.batting_order - b.batting_order);

  // 投手成績
  const pitcherStats = stats.filter(
    (s) => s.innings_pitched > 0 || s.pitches_thrown > 0
  );

  // 安打数・失策数（PlayByPlay から）
  const HIT_RESULTS = ["single", "double", "triple", "homerun"];
  const totalHits =
    battingStats.length > 0
      ? battingStats.reduce((sum, s) => sum + s.hits, 0)
      : plays.filter((p) => HIT_RESULTS.includes(p.result)).length;
  const totalErrors = plays.filter((p) => p.error_by !== null).length;

  const shareTitle = `${teamName} vs ${game.opponent_name} 試合結果 ${game.score_team ?? 0}-${game.score_opponent ?? 0}`;

  // 早稲田式スコアシート用データ変換
  // plays → PlayByPlay[] に変換（公開APIはDBカラム名そのままを返すため正規化する）
  const playByPlays: PlayByPlay[] = plays.map((p, i) => ({
    game_id: game.id,
    team_id: game.team_id,
    inning: p.inning,
    inning_half: p.half as InningHalf,
    play_number: i + 1,
    batter_id: p.batter_id,
    pitcher_id: "",
    batting_order: p.batting_order,
    play_result: p.result as PlayResult,
    balls_before: p.balls ?? 0,
    strikes_before: p.strikes ?? 0,
    outs_before: 0,
    runners_before: { first: null, second: null, third: null },
    runners_after: { first: null, second: null, third: null },
    outs_after: 0,
    score_team_after: 0,
    score_opponent_after: 0,
    rbis: p.rbi ?? 0,
    pitch_count: 0,
    fielding_sequence: p.fielding_sequence ?? p.result_detail ?? undefined,
    error_by: p.error_by ?? undefined,
  }));

  // lineups → GameLineup[] に変換
  const gameLineups: GameLineup[] = lineups.map((l) => ({
    id: l.player_id,
    game_id: game.id,
    team_id: game.team_id,
    player_id: l.player_id,
    batting_order: l.batting_order ?? undefined,
    is_starter: true,
    created_at: "",
    players: l.players
      ? {
          id: l.players.id,
          name: showPlayerNames !== false ? l.players.name : `#${l.players.number}`,
          number: l.players.number,
          position: "",
        }
      : null,
  })) as GameLineup[];

  // 勝敗集計（この画面は1試合なので wins/losses/draws は不使用）

  return (
    <div className="min-h-screen bg-gray-50">
      {/* ヘッダー */}
      <div className="bg-white px-4 py-4 shadow-sm">
        <div className="mx-auto max-w-md">
          <p className="text-xs text-gray-500">{game.game_date}</p>
          <div className="mt-1 flex items-center gap-2">
            <h1 className="text-base font-bold text-gray-900">
              {teamName} vs {game.opponent_name}
            </h1>
            {resultConfig && (
              <span className={`text-sm font-bold ${resultConfig.color}`}>
                [{resultConfig.label}]
              </span>
            )}
          </div>
          <p className="text-xs text-gray-400">
            {getGameTypeLabel(game.game_type)}
          </p>
        </div>
      </div>

      <div className="mx-auto max-w-md space-y-4 p-4">
        {/* スコアボード */}
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-center gap-6 py-2">
              <div className="text-center">
                <div className="text-xs text-gray-500">{teamName}</div>
                <div className="text-4xl font-bold text-gray-900">
                  {game.score_team ?? 0}
                </div>
              </div>
              <div className="text-lg font-bold text-gray-400">-</div>
              <div className="text-center">
                <div className="text-xs text-gray-500">{game.opponent_name}</div>
                <div className="text-4xl font-bold text-gray-900">
                  {game.score_opponent ?? 0}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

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
                      <th scope="col" className="px-1 py-1 font-bold text-gray-700">R</th>
                      <th scope="col" className="px-1 py-1 font-bold text-gray-700">H</th>
                      <th scope="col" className="px-1 py-1 font-bold text-gray-700">E</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-b border-gray-100">
                      <th scope="row" className="whitespace-nowrap px-2 py-1 text-left font-medium text-gray-700">{teamName}</th>
                      {inningScores.map((s) =>
                        isUnplayedCell(unplayedHalf, s.inning, "team") ? (
                          <td key={s.inning} className="px-1 py-1 text-gray-400">×</td>
                        ) : (
                          <td key={s.inning} className="px-1 py-1">{s.score_team}</td>
                        )
                      )}
                      <td className="px-1 py-1 font-bold">
                        {game.score_team ?? inningScores.reduce((sum, s) => sum + s.score_team, 0)}
                      </td>
                      <td className="px-1 py-1 text-gray-600">{totalHits}</td>
                      <td className="px-1 py-1 text-gray-600">{totalErrors}</td>
                    </tr>
                    <tr>
                      <th scope="row" className="whitespace-nowrap px-2 py-1 text-left font-medium text-gray-700">{game.opponent_name}</th>
                      {inningScores.map((s) =>
                        isUnplayedCell(unplayedHalf, s.inning, "opponent") ? (
                          <td key={s.inning} className="px-1 py-1 text-gray-400">×</td>
                        ) : (
                          <td key={s.inning} className="px-1 py-1">{s.score_opponent}</td>
                        )
                      )}
                      <td className="px-1 py-1 font-bold">
                        {game.score_opponent ?? inningScores.reduce((sum, s) => sum + s.score_opponent, 0)}
                      </td>
                      <td className="px-1 py-1 text-gray-600">-</td>
                      <td className="px-1 py-1 text-gray-600">-</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}

        {/* 早稲田式スコアシート */}
        {playByPlays.length > 0 && gameLineups.length > 0 && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">スコアシート（早稲田式）</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto p-2">
              <ScoresheetGrid
                lineup={gameLineups}
                plays={playByPlays}
                totalInnings={game.total_innings ?? 7}
              />
            </CardContent>
          </Card>
        )}

        {/* 打撃成績 */}
        {battingStats.length > 0 && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">打撃成績</CardTitle>
            </CardHeader>
            <CardContent className="px-2 pb-4">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-gray-200">
                      <th scope="col" className="px-1 py-1.5 text-center text-gray-500">打順</th>
                      <th scope="col" className="px-2 py-1.5 text-left text-gray-500">選手</th>
                      <th scope="col" className="px-1 py-1.5 text-center text-gray-500">打数</th>
                      <th scope="col" className="px-1 py-1.5 text-center text-gray-500">安打</th>
                      <th scope="col" className="px-1 py-1.5 text-center text-gray-500">打点</th>
                      <th scope="col" className="px-1 py-1.5 text-center text-gray-500">四球</th>
                      <th scope="col" className="px-1 py-1.5 text-center text-gray-500">打率</th>
                    </tr>
                  </thead>
                  <tbody>
                    {battingStats.map((s) => (
                      <tr key={s.player_id} className="border-b border-gray-50">
                        <td className="px-1 py-1.5 text-center text-gray-500">
                          {s.batting_order < 99 ? s.batting_order : "-"}
                        </td>
                        <td className="px-2 py-1.5">
                          <span className="font-medium text-gray-900">
                            {displayName(s.players)}
                          </span>
                          {showPlayerNames !== false && (
                            <span className="ml-1 text-gray-400">
                              #{s.players?.number ?? "-"}
                            </span>
                          )}
                        </td>
                        <td className="px-1 py-1.5 text-center">{s.at_bats}</td>
                        <td className="px-1 py-1.5 text-center font-medium">{s.hits}</td>
                        <td className="px-1 py-1.5 text-center">{s.rbis}</td>
                        <td className="px-1 py-1.5 text-center">{s.walks}</td>
                        <td className="px-1 py-1.5 text-center font-medium text-green-700">
                          {formatRate3(calcBattingAverage(s.hits, s.at_bats))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}

        {/* 投手成績 */}
        {pitcherStats.length > 0 && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">投手成績</CardTitle>
            </CardHeader>
            <CardContent className="px-2 pb-4">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-gray-200">
                      <th scope="col" className="px-2 py-1.5 text-left text-gray-500">投手</th>
                      <th scope="col" className="px-1 py-1.5 text-center text-gray-500">投球回</th>
                      <th scope="col" className="px-1 py-1.5 text-center text-gray-500">投球数</th>
                      <th scope="col" className="px-1 py-1.5 text-center text-gray-500">被安打</th>
                      <th scope="col" className="px-1 py-1.5 text-center text-gray-500">自責</th>
                      <th scope="col" className="px-1 py-1.5 text-center text-gray-500">四球</th>
                      <th scope="col" className="px-1 py-1.5 text-center text-gray-500">三振</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pitcherStats.map((s) => (
                      <tr key={s.player_id} className="border-b border-gray-50">
                        <td className="px-2 py-1.5">
                          <span className="font-medium text-gray-900">
                            {displayName(s.players)}
                          </span>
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
                        <td className="px-1 py-1.5 text-center">{s.pitches_thrown}</td>
                        <td className="px-1 py-1.5 text-center">{s.hits_allowed}</td>
                        <td className="px-1 py-1.5 text-center">{s.earned_runs}</td>
                        <td className="px-1 py-1.5 text-center">{s.walks_allowed}</td>
                        <td className="px-1 py-1.5 text-center">{s.strikeouts_pitched}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}

        {/* 記号の説明（スコアシートがある場合） */}
        {playByPlays.length > 0 && gameLineups.length > 0 && <ScoresheetLegend />}

        {/* シェアボタン */}
        <Card>
          <CardContent className="p-4">
            <p className="mb-3 text-xs font-medium text-gray-500">試合結果をシェア</p>
            <ShareButtons gameId={gameId} title={shareTitle} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
