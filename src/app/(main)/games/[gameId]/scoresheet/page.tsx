"use client";

import { useState, useEffect } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import { ChevronDown, ChevronRight } from "lucide-react";
import { getGame, getGameLineups, getGameStats } from "@/lib/supabase/queries/games";
import { getPlayByPlays } from "@/lib/supabase/queries/scorebook-live";
import { PLAY_RESULTS } from "@/lib/constants/baseball";
import type { Game, GameLineup, PlayerGameStats, InningScore } from "@/types";
import type { PlayByPlay, PlayResult } from "@/types/scorebook";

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

interface PitcherAccum {
  player_id: string;
  name: string;
  number: number;
  pitches: number;
  hits_allowed: number;
  earned_runs: number;
  walks_allowed: number;
  strikeouts_pitched: number;
  outs_recorded: number; // 3 outs = 1 inning
}

const HIT_RESULTS: PlayResult[] = ["single", "double", "triple", "homerun"];
const WALK_RESULTS: PlayResult[] = ["walk", "intentional_walk", "hit_by_pitch"];
const STRIKEOUT_RESULTS: PlayResult[] = ["strikeout_swinging", "strikeout_looking"];
const OUT_RESULTS: PlayResult[] = [
  "groundout", "flyout", "lineout", "popout",
  "strikeout_swinging", "strikeout_looking",
  "sacrifice_bunt", "sacrifice_fly",
  "fielders_choice", "double_play",
  "caught_stealing",
];

function isHit(result: PlayResult): boolean {
  return HIT_RESULTS.includes(result);
}

function isWalk(result: PlayResult): boolean {
  return WALK_RESULTS.includes(result);
}

function isStrikeout(result: PlayResult): boolean {
  return STRIKEOUT_RESULTS.includes(result);
}

function isOut(result: PlayResult): boolean {
  return OUT_RESULTS.includes(result);
}

// 打数カウント対象: 四球・死球・犠打・犠飛・盗塁死は打数に含まない
function countsAsAtBat(result: PlayResult): boolean {
  return !WALK_RESULTS.includes(result) &&
    result !== "sacrifice_bunt" &&
    result !== "sacrifice_fly" &&
    result !== "caught_stealing";
}

// 投球回の表記（1/3, 2/3）
function formatInningsPitched(outs: number): string {
  const full = Math.floor(outs / 3);
  const rem = outs % 3;
  if (rem === 0) return `${full}`;
  return `${full}${rem === 1 ? "⅓" : "⅔"}`;
}

// ============================================================
// 集計ロジック
// ============================================================

function accumulateBatting(
  plays: PlayByPlay[],
  lineups: GameLineup[]
): BattingAccum[] {
  const map = new Map<string, BattingAccum>();

  // lineup の打順ベースで初期化
  for (const l of lineups) {
    const p = l.players;
    if (!p) continue;
    map.set(l.player_id, {
      player_id: l.player_id,
      name: p.name,
      number: p.number,
      batting_order: l.batting_order ?? 99,
      at_bats: 0,
      hits: 0,
      rbis: 0,
      walks: 0,
      strikeouts: 0,
    });
  }

  for (const play of plays) {
    // stolen_base / caught_stealing は打席行為でないため除外
    if (play.play_result === "stolen_base" || play.play_result === "caught_stealing") continue;

    let entry = map.get(play.batter_id);
    if (!entry) {
      // lineup 外の選手（途中交代等）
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

function accumulatePitching(plays: PlayByPlay[]): PitcherAccum[] {
  const map = new Map<string, PitcherAccum>();

  for (const play of plays) {
    if (play.play_result === "stolen_base") continue;

    let entry = map.get(play.pitcher_id);
    if (!entry) {
      const pitcher = play.pitcher;
      entry = {
        player_id: play.pitcher_id,
        name: pitcher?.name ?? "不明",
        number: pitcher?.number ?? 0,
        pitches: 0,
        hits_allowed: 0,
        earned_runs: 0,
        walks_allowed: 0,
        strikeouts_pitched: 0,
        outs_recorded: 0,
      };
      map.set(play.pitcher_id, entry);
    }

    entry.pitches += play.pitch_count ?? 0;
    if (isHit(play.play_result)) entry.hits_allowed++;
    if (isWalk(play.play_result)) entry.walks_allowed++;
    if (isStrikeout(play.play_result)) entry.strikeouts_pitched++;
    if (isOut(play.play_result)) {
      // 併殺打は2アウト
      entry.outs_recorded += play.play_result === "double_play" ? 2 : 1;
    }
    // earned_runs: score_team_after との差分で簡易計算（rbis を代用）
    entry.earned_runs += play.rbis ?? 0;
  }

  return Array.from(map.values());
}

// イニングごとのスコア集計（PlayByPlay から算出）
interface InningScoreRow {
  inning: number;
  scoreTeam: number;
  scoreOpponent: number;
}

function buildInningScores(
  plays: PlayByPlay[],
  totalInnings: number
): InningScoreRow[] {
  const map = new Map<number, InningScoreRow>();

  for (let i = 1; i <= totalInnings; i++) {
    map.set(i, { inning: i, scoreTeam: 0, scoreOpponent: 0 });
  }

  // 各イニングの最後のプレーからスコアを取得
  // inning_half=top は自チーム攻撃、bottom は相手チーム攻撃
  // ただし is_home フラグによって逆転することがある
  // 今回は game.is_home を参照するので後で補完する
  for (const play of plays) {
    const row = map.get(play.inning) ?? {
      inning: play.inning,
      scoreTeam: 0,
      scoreOpponent: 0,
    };
    map.set(play.inning, row);
  }

  return Array.from(map.values()).sort((a, b) => a.inning - b.inning);
}

// イニングスコアを game.inning_scores から取得（優先）
function getInningScoresFromGame(game: Game): InningScoreRow[] {
  if (!game.inning_scores || game.inning_scores.length === 0) return [];
  return game.inning_scores.map((is: InningScore) => ({
    inning: is.inning,
    scoreTeam: is.score_team,
    scoreOpponent: is.score_opponent,
  }));
}

// 安打数を PlayByPlay から集計
function countHits(plays: PlayByPlay[]): number {
  return plays.filter((p) => isHit(p.play_result)).length;
}

// 失策数を PlayByPlay から集計
function countErrors(plays: PlayByPlay[]): number {
  return plays.filter((p) => p.error_by != null).length;
}

// ============================================================
// サブコンポーネント: イニングスコアボード
// ============================================================

interface ScorebordProps {
  game: Game;
  inningScores: InningScoreRow[];
  totalHits: number;
  totalErrors: number;
  opponentHits: number;
  opponentErrors: number;
}

function InningScoreboard({
  game,
  inningScores,
  totalHits,
  totalErrors,
  opponentHits,
  opponentErrors,
}: ScorebordProps) {
  const innings = inningScores.length > 0 ? inningScores : [];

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
                <th scope="col" className="w-20 px-2 py-1.5 text-left font-medium text-gray-500">
                  チーム
                </th>
                {innings.map((row) => (
                  <th
                    key={row.inning}
                    scope="col"
                    className="min-w-[24px] px-1 py-1.5 font-medium text-gray-500"
                  >
                    {row.inning}
                  </th>
                ))}
                <th scope="col" className="min-w-[28px] px-1 py-1.5 font-bold text-gray-700">R</th>
                <th scope="col" className="min-w-[28px] px-1 py-1.5 font-bold text-gray-700">H</th>
                <th scope="col" className="min-w-[28px] px-1 py-1.5 font-bold text-gray-700">E</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-gray-100">
                <th scope="row" className="px-2 py-1.5 text-left font-medium text-gray-700">
                  自チーム
                </th>
                {innings.map((row) => (
                  <td key={row.inning} className="px-1 py-1.5 text-gray-900">
                    {row.scoreTeam}
                  </td>
                ))}
                <td className="px-1 py-1.5 font-bold text-gray-900">
                  {game.score_team ?? innings.reduce((s, r) => s + r.scoreTeam, 0)}
                </td>
                <td className="px-1 py-1.5 text-gray-700">{totalHits}</td>
                <td className="px-1 py-1.5 text-gray-700">{totalErrors}</td>
              </tr>
              <tr>
                <th scope="row" className="whitespace-nowrap px-2 py-1.5 text-left font-medium text-gray-700">
                  {game.opponent_name}
                </th>
                {innings.map((row) => (
                  <td key={row.inning} className="px-1 py-1.5 text-gray-900">
                    {row.scoreOpponent}
                  </td>
                ))}
                <td className="px-1 py-1.5 font-bold text-gray-900">
                  {game.score_opponent ?? innings.reduce((s, r) => s + r.scoreOpponent, 0)}
                </td>
                <td className="px-1 py-1.5 text-gray-700">{opponentHits}</td>
                <td className="px-1 py-1.5 text-gray-700">{opponentErrors}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}

// ============================================================
// サブコンポーネント: プレーバイプレー詳細
// ============================================================

interface PlayByPlaySectionProps {
  plays: PlayByPlay[];
}

function PlayByPlaySection({ plays }: PlayByPlaySectionProps) {
  // イニングごとにグループ化
  const inningGroups = new Map<string, PlayByPlay[]>();
  for (const play of plays) {
    const key = `${play.inning}-${play.inning_half}`;
    const group = inningGroups.get(key) ?? [];
    group.push(play);
    inningGroups.set(key, group);
  }

  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const toggleInning = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const INNING_HALF_LABEL: Record<string, string> = { top: "表", bottom: "裏" };

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">プレーバイプレー</CardTitle>
      </CardHeader>
      <CardContent className="space-y-1 pb-4">
        {Array.from(inningGroups.entries()).map(([key, groupPlays]) => {
          const [inning, half] = key.split("-");
          const label = `${inning}回${INNING_HALF_LABEL[half] ?? half}`;
          const isOpen = expanded.has(key);

          return (
            <div key={key} className="rounded-lg border border-gray-100">
              <button
                type="button"
                className="flex w-full items-center justify-between px-3 py-2 text-left"
                onClick={() => toggleInning(key)}
              >
                <span className="text-xs font-medium text-gray-700">{label}</span>
                <span className="flex items-center gap-1 text-[10px] text-gray-400">
                  {groupPlays.length}打席
                  {isOpen ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </span>
              </button>
              {isOpen && (
                <div className="divide-y divide-gray-50 border-t border-gray-100">
                  {groupPlays.map((play, idx) => {
                    const resultInfo = PLAY_RESULTS[play.play_result as keyof typeof PLAY_RESULTS];
                    const batterName = play.batter?.name ?? "不明";
                    const runnersBefore = play.runners_before;
                    const runnersDesc: string[] = [];
                    if (runnersBefore.first) runnersDesc.push("1塁");
                    if (runnersBefore.second) runnersDesc.push("2塁");
                    if (runnersBefore.third) runnersDesc.push("3塁");

                    return (
                      <div
                        key={play.id ?? idx}
                        className="flex items-start gap-2 px-3 py-1.5 text-xs"
                      >
                        <span className="mt-0.5 min-w-[16px] text-center font-medium text-gray-400">
                          {idx + 1}
                        </span>
                        <div className="flex-1">
                          <span className="font-medium text-gray-800">
                            {batterName}
                          </span>
                          <span className="mx-1 text-gray-400">→</span>
                          <span className="font-semibold text-gray-700">
                            {resultInfo?.label ?? play.play_result}
                          </span>
                          {play.rbis > 0 && (
                            <span className="ml-1 text-green-600">
                              ({play.rbis}点)
                            </span>
                          )}
                          {runnersDesc.length > 0 && (
                            <span className="ml-1 text-gray-400">
                              [{runnersDesc.join("・")}]
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-gray-300">
                          {play.outs_before}死
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
        {inningGroups.size === 0 && (
          <p className="py-4 text-center text-xs text-gray-400">
            プレーデータがありません
          </p>
        )}
      </CardContent>
    </Card>
  );
}

// ============================================================
// メインページ
// ============================================================

export default function ScoresheetPage() {
  const params = useParams();
  const gameId = params.gameId as string;

  const [game, setGame] = useState<Game | null>(null);
  const [lineups, setLineups] = useState<GameLineup[]>([]);
  const [stats, setStats] = useState<PlayerGameStats[]>([]);
  const [plays, setPlays] = useState<PlayByPlay[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        const [gameData, lineupData, statsData, playsData] = await Promise.all([
          getGame(gameId),
          getGameLineups(gameId),
          getGameStats(gameId),
          getPlayByPlays(gameId),
        ]);
        setGame(gameData);
        setLineups(lineupData);
        setStats(statsData);
        setPlays(playsData);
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

  // player_game_stats があればそちらを優先、なければ PlayByPlay から集計
  const hasStats = stats.length > 0;

  // 打撃成績（stats 優先）
  const battingRows: BattingAccum[] = hasStats
    ? stats
        .filter((s) => s.at_bats > 0 || s.hits > 0 || s.walks > 0)
        .map((s) => ({
          player_id: s.player_id,
          name: s.players?.name ?? "不明",
          number: s.players?.number ?? 0,
          batting_order:
            lineups.find((l) => l.player_id === s.player_id)?.batting_order ??
            99,
          at_bats: s.at_bats,
          hits: s.hits,
          rbis: s.rbis,
          walks: s.walks,
          strikeouts: s.strikeouts,
        }))
        .sort((a, b) => a.batting_order - b.batting_order)
    : accumulateBatting(plays, lineups);

  // 投手成績（stats 優先）
  const pitcherRows: PitcherAccum[] = hasStats
    ? stats
        .filter((s) => s.innings_pitched > 0 || s.pitches_thrown > 0)
        .map((s) => ({
          player_id: s.player_id,
          name: s.players?.name ?? "不明",
          number: s.players?.number ?? 0,
          pitches: s.pitches_thrown,
          hits_allowed: s.hits_allowed,
          earned_runs: s.earned_runs,
          walks_allowed: s.walks_allowed,
          strikeouts_pitched: s.strikeouts_pitched,
          outs_recorded: Math.round(s.innings_pitched * 3),
        }))
    : accumulatePitching(plays);

  // イニングスコア
  const inningScores =
    getInningScoresFromGame(game).length > 0
      ? getInningScoresFromGame(game)
      : buildInningScores(plays, game.total_innings ?? 7);

  // 安打・失策数
  const totalHits = hasStats
    ? stats.reduce((sum, s) => sum + (s.hits ?? 0), 0)
    : countHits(plays);
  const totalErrors = countErrors(plays);
  // 相手チームの安打・失策は現時点では N/A
  const opponentHits = 0;
  const opponentErrors = 0;

  return (
    <div className="flex flex-col">
      {/* ヘッダー */}
      <div className="flex items-center gap-2 border-b border-gray-200 bg-white px-4 py-3">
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
        <h2 className="text-base font-bold text-gray-900">スコアシート</h2>
      </div>

      <div className="space-y-4 p-4">
        {/* 試合タイトル */}
        <div className="text-center">
          <p className="text-xs text-gray-500">{game.game_date}</p>
          <p className="mt-0.5 text-sm font-bold text-gray-800">
            自チーム vs {game.opponent_name}
          </p>
          {game.venue && (
            <p className="mt-0.5 text-xs text-gray-400">{game.venue}</p>
          )}
        </div>

        {/* イニングスコアボード */}
        <InningScoreboard
          game={game}
          inningScores={inningScores}
          totalHits={totalHits}
          totalErrors={totalErrors}
          opponentHits={opponentHits}
          opponentErrors={opponentErrors}
        />

        {/* 打撃成績 */}
        {battingRows.length > 0 && (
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
        )}

        {/* 投手成績 */}
        {pitcherRows.length > 0 && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">投手成績</CardTitle>
            </CardHeader>
            <CardContent className="px-2 pb-4">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-gray-200">
                      <th scope="col" className="px-2 py-1.5 text-left font-medium text-gray-500">投手</th>
                      <th scope="col" className="px-1 py-1.5 text-center font-medium text-gray-500">投球回</th>
                      <th scope="col" className="px-1 py-1.5 text-center font-medium text-gray-500">投球数</th>
                      <th scope="col" className="px-1 py-1.5 text-center font-medium text-gray-500">被安打</th>
                      <th scope="col" className="px-1 py-1.5 text-center font-medium text-gray-500">自責点</th>
                      <th scope="col" className="px-1 py-1.5 text-center font-medium text-gray-500">四球</th>
                      <th scope="col" className="px-1 py-1.5 text-center font-medium text-gray-500">三振</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pitcherRows.map((row) => (
                      <tr key={row.player_id} className="border-b border-gray-50">
                        <td className="px-2 py-1.5">
                          <span className="font-medium text-gray-900">{row.name}</span>
                          <span className="ml-1 text-gray-400">#{row.number}</span>
                        </td>
                        <td className="px-1 py-1.5 text-center">
                          {formatInningsPitched(row.outs_recorded)}
                        </td>
                        <td className="px-1 py-1.5 text-center">{row.pitches}</td>
                        <td className="px-1 py-1.5 text-center">{row.hits_allowed}</td>
                        <td className="px-1 py-1.5 text-center">{row.earned_runs}</td>
                        <td className="px-1 py-1.5 text-center">{row.walks_allowed}</td>
                        <td className="px-1 py-1.5 text-center">{row.strikeouts_pitched}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}

        {/* プレーバイプレー詳細 */}
        {plays.length > 0 && <PlayByPlaySection plays={plays} />}
      </div>
    </div>
  );
}
