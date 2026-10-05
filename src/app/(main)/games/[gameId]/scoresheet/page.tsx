"use client";

import { useState, useEffect } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import { getGame, getGameLineups, getGameStats } from "@/lib/supabase/queries/games";
import { getPlayByPlays, getSubstitutions } from "@/lib/supabase/queries/scorebook-live";
import { getTeam } from "@/lib/supabase/queries/teams";
import InningScoreBoard from "@/components/scorebook/InningScoreBoard";
import ScoresheetGrid from "@/components/scorebook/ScoresheetGrid";
import PitcherStatsPanel from "@/components/scorebook/PitcherStatsPanel";
import ScoresheetLegend from "@/components/scorebook/ScoresheetLegend";
import { isAtBatContinuingResult } from "@/lib/scorebook/play-kinds";
import {
  buildBattingOrder,
  buildPitchingOrder,
  sortByPlayerOrder,
} from "@/lib/utils/game-stat-order";
import type { Game, GameLineup, PlayerGameStats } from "@/types";
import type { Substitution, PlayByPlay, PlayResult } from "@/types/scorebook";

// ============================================================
// ヘルパー型・定数
// ============================================================

interface BattingAccum {
  player_id: string;
  name: string;
  number: number;
  batting_order: number;
  at_bats: number;
  hits: number;
  rbis: number;
  walks: number;
  strikeouts: number;
}

const HIT_RESULTS: PlayResult[] = ["single", "double", "triple", "homerun"];
const WALK_RESULTS: PlayResult[] = ["walk", "intentional_walk", "hit_by_pitch"];
const STRIKEOUT_RESULTS: PlayResult[] = ["strikeout_swinging", "strikeout_looking"];

function isHit(result: PlayResult): boolean {
  return HIT_RESULTS.includes(result);
}

function isWalk(result: PlayResult): boolean {
  return WALK_RESULTS.includes(result);
}

function isStrikeout(result: PlayResult): boolean {
  return STRIKEOUT_RESULTS.includes(result);
}

// 打数カウント対象
function countsAsAtBat(result: PlayResult): boolean {
  return !WALK_RESULTS.includes(result) &&
    result !== "sacrifice_bunt" &&
    result !== "sacrifice_fly" &&
    result !== "caught_stealing";
}

// ============================================================
// 集計ロジック
// ============================================================

function accumulateBatting(
  plays: PlayByPlay[],
  lineups: GameLineup[]
): BattingAccum[] {
  const map = new Map<string, BattingAccum>();

  for (const l of lineups) {
    const p = l.players;
    if (!p) continue;
    map.set(l.player_id, {
      player_id: l.player_id,
      name: p.name,
      number: l.game_number ?? p.number,
      batting_order: l.batting_order ?? 99,
      at_bats: 0,
      hits: 0,
      rbis: 0,
      walks: 0,
      strikeouts: 0,
    });
  }

  for (const play of plays) {
    // 走者のプレー（盗塁・盗塁死・牽制死・暴投・捕逸・牽制悪送球）と特殊プレー（相手投手交代）は打席ではない
    // （打数・安打・打点に含めない。暴投・捕逸・牽制悪送球の生還は得点だが打点ではない）
    if (isAtBatContinuingResult(play.play_result)) {
      continue;
    }

    let entry = map.get(play.batter_id);
    if (!entry) {
      const batter = play.batter;
      entry = {
        player_id: play.batter_id,
        name: batter?.name ?? "不明",
        number: batter?.number ?? 0,
        batting_order: 99,
        at_bats: 0,
        hits: 0,
        rbis: 0,
        walks: 0,
        strikeouts: 0,
      };
      map.set(play.batter_id, entry);
    }

    if (countsAsAtBat(play.play_result)) entry.at_bats++;
    if (isHit(play.play_result)) entry.hits++;
    if (isWalk(play.play_result)) entry.walks++;
    if (isStrikeout(play.play_result)) entry.strikeouts++;
    entry.rbis += play.rbis ?? 0;
  }

  return Array.from(map.values()).sort(
    (a, b) => a.batting_order - b.batting_order
  );
}

function countHits(plays: PlayByPlay[]): number {
  return plays.filter((p) => isHit(p.play_result)).length;
}

function countErrors(plays: PlayByPlay[]): number {
  return plays.filter((p) => p.error_by != null).length;
}

// ============================================================
// メインページ
// ============================================================

export default function ScoresheetPage() {
  const params = useParams();
  const gameId = params.gameId as string;

  const [game, setGame] = useState<Game | null>(null);
  const [teamName, setTeamName] = useState<string>("自チーム");
  const [lineups, setLineups] = useState<GameLineup[]>([]);
  const [stats, setStats] = useState<PlayerGameStats[]>([]);
  const [plays, setPlays] = useState<PlayByPlay[]>([]);
  const [substitutions, setSubstitutions] = useState<Substitution[]>([]);
  // 登板した順（投手成績の並び順）。相手打席（守備時の記録）から求めるため、plays を絞る前に決める
  const [pitchingOrder, setPitchingOrder] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        const [gameData, lineupData, statsData, playsData, subsData] = await Promise.all([
          getGame(gameId),
          getGameLineups(gameId),
          getGameStats(gameId),
          getPlayByPlays(gameId),
          getSubstitutions(gameId),
        ]);
        setGame(gameData);
        setLineups(lineupData);
        setStats(statsData);
        // 途中出場した選手をスコアシートに載せるため交代記録も持つ
        setSubstitutions(subsData);
        setPitchingOrder(buildPitchingOrder(lineupData, playsData));
        // 相手打席（守備時の記録）は自チームのスコアシートに載せない
        setPlays(playsData.filter((p) => !p.is_opponent_play));
        if (gameData?.team_id) {
          try {
            const team = await getTeam(gameData.team_id);
            if (team?.name) setTeamName(team.name);
          } catch {
            // チーム名取得失敗時はフォールバック「自チーム」のまま
          }
        }
      } catch {
        setError("スコアシートデータの取得に失敗しました");
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [gameId]);

  if (isLoading) return <Loading className="min-h-screen" />;
  if (error) return <ErrorDisplay message={error} />;
  if (!game) return <ErrorDisplay message="試合が見つかりません" />;

  const hasStats = stats.length > 0;

  // 打撃成績（stats 優先）。打順の順（途中出場の選手は交代した打順の枠で元の選手の下）に並べ、
  // 並び順に出てこない選手（手で追加した選手など）は最後に元の順番のまま
  const battingOrder = buildBattingOrder(lineups, substitutions);
  const battingRows: BattingAccum[] = hasStats
    ? sortByPlayerOrder(stats, battingOrder)
        .filter((s) => s.at_bats > 0 || s.hits > 0 || s.walks > 0)
        .map((s) => ({
          player_id: s.player_id,
          name: s.players?.name ?? "不明",
          number:
            lineups.find((l) => l.player_id === s.player_id)?.game_number ??
            s.players?.number ??
            0,
          batting_order:
            lineups.find((l) => l.player_id === s.player_id)?.batting_order ?? 99,
          at_bats: s.at_bats,
          hits: s.hits,
          rbis: s.rbis,
          walks: s.walks,
          strikeouts: s.strikeouts,
        }))
    : sortByPlayerOrder(accumulateBatting(plays, lineups), battingOrder);

  const totalHits = hasStats
    ? stats.reduce((sum, s) => sum + (s.hits ?? 0), 0)
    : countHits(plays);
  const totalErrors = countErrors(plays);

  // プレー記録・打撃成績・投手成績のいずれも無い場合の判定
  // （イニングスコアボードのみの表示になるため、空であることを明示する）
  const hasPitcherStats = stats.some(
    (s) => s.innings_pitched > 0 || s.pitches_thrown > 0
  );
  const isEmpty =
    plays.length === 0 && battingRows.length === 0 && !hasPitcherStats;

  return (
    <div className="flex flex-col print:block">
      {/* ヘッダー（印刷時非表示） */}
      <div className="no-print flex items-center gap-2 border-b border-gray-200 bg-white px-4 py-3">
        <Link
          href={`/games/${gameId}`}
          className="flex min-h-[44px] min-w-[44px] items-center justify-center p-2"
        >
          <svg
            className="h-5 w-5 text-gray-600"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={2}
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M15.75 19.5 8.25 12l7.5-7.5"
            />
          </svg>
        </Link>
        <h2 className="flex-1 text-base font-bold text-gray-900">スコアシート</h2>
        <Link
          href={`/games/${gameId}/scorebook`}
          className="flex min-h-[44px] items-center justify-center rounded-md border border-gray-300 px-3 py-1 text-xs text-gray-600 hover:bg-gray-50"
        >
          <span aria-hidden="true">📷</span>写真
        </Link>
        <button
          type="button"
          onClick={() => window.print()}
          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-gray-300 px-3 py-1 text-xs text-gray-600 hover:bg-gray-50"
        >
          <span aria-hidden="true">🖨️</span>印刷
        </button>
      </div>

      <div className="scoresheet-container space-y-4 p-4">
        {/* 試合タイトル */}
        <div className="text-center">
          <p className="text-xs text-gray-500">{game.game_date}</p>
          {game.tournament_name && (
            <p className="mt-0.5 text-xs font-medium text-gray-600">{game.tournament_name}</p>
          )}
          <p className="mt-0.5 text-sm font-bold text-gray-800">
            {teamName} vs {game.opponent_name}
          </p>
          {game.venue && (
            <p className="mt-0.5 text-xs text-gray-400">{game.venue}</p>
          )}
        </div>

        {/* イニングスコアボード */}
        <InningScoreBoard
          game={game}
          teamName={teamName}
          totalHits={totalHits}
          totalErrors={totalErrors}
        />

        {/* 早稲田式スコアシート（plays がある場合）/ 従来の打撃成績テーブル（フォールバック） */}
        {plays.length > 0 ? (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">スコアシート（早稲田式）</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto p-2">
              <ScoresheetGrid
                lineup={lineups}
                plays={plays}
                substitutions={substitutions}
                totalInnings={game.total_innings ?? 7}
              />
            </CardContent>
          </Card>
        ) : (
          /* 従来の打撃成績テーブル（フォールバック） */
          battingRows.length > 0 && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">打撃成績</CardTitle>
              </CardHeader>
              <CardContent className="px-2 pb-4">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-gray-200">
                        <th scope="col" className="px-1 py-1.5 text-center font-medium text-gray-500">#</th>
                        <th scope="col" className="px-2 py-1.5 text-left font-medium text-gray-500">選手</th>
                        <th scope="col" className="px-1 py-1.5 text-center font-medium text-gray-500">打数</th>
                        <th scope="col" className="px-1 py-1.5 text-center font-medium text-gray-500">安打</th>
                        <th scope="col" className="px-1 py-1.5 text-center font-medium text-gray-500">打点</th>
                        <th scope="col" className="px-1 py-1.5 text-center font-medium text-gray-500">四球</th>
                        <th scope="col" className="px-1 py-1.5 text-center font-medium text-gray-500">三振</th>
                        <th scope="col" className="px-1 py-1.5 text-center font-medium text-gray-500">打率</th>
                      </tr>
                    </thead>
                    <tbody>
                      {battingRows.map((row) => (
                        <tr key={row.player_id} className="border-b border-gray-50">
                          <td className="px-1 py-1.5 text-center text-gray-500">
                            {row.batting_order < 99 ? row.batting_order : "-"}
                          </td>
                          <td className="px-2 py-1.5">
                            <span className="font-medium text-gray-900">{row.name}</span>
                            <span className="ml-1 text-gray-400">#{row.number}</span>
                          </td>
                          <td className="px-1 py-1.5 text-center">{row.at_bats}</td>
                          <td className="px-1 py-1.5 text-center font-medium">{row.hits}</td>
                          <td className="px-1 py-1.5 text-center">{row.rbis}</td>
                          <td className="px-1 py-1.5 text-center">{row.walks}</td>
                          <td className="px-1 py-1.5 text-center">{row.strikeouts}</td>
                          <td className="px-1 py-1.5 text-center font-medium text-green-700">
                            {row.at_bats > 0
                              ? (row.hits / row.at_bats).toFixed(3)
                              : "---"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          )
        )}

        {/* 記録が何もない場合の案内（イニングスコアボードのみ表示される状態） */}
        {isEmpty && (
          <Card>
            <CardContent className="px-4 py-6">
              <p className="text-center text-xs text-gray-500">
                この試合のプレー記録・成績はまだ登録されていません
              </p>
            </CardContent>
          </Card>
        )}

        {/* 投手成績パネル */}
        <PitcherStatsPanel
          stats={sortByPlayerOrder(stats, pitchingOrder)}
          totalInnings={game.total_innings ?? 7}
        />

        {/* 記号の説明（スコアシートがある場合） */}
        {plays.length > 0 && <ScoresheetLegend />}
      </div>
    </div>
  );
}
