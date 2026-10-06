"use client";

import { useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Pencil } from "lucide-react";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { usePermission } from "@/hooks/usePermission";
import { getGame, getGameLineups, getGameStats, deleteGame } from "@/lib/supabase/queries/games";
import { getOpponentPlayPitchers, getSubstitutions } from "@/lib/supabase/queries/scorebook-live";
import { getErrorMessage } from "@/lib/supabase/error-handler";
import {
  calcBattingAverage,
  calcERA,
  formatInningsPitched,
  formatRate2,
  formatRate3,
} from "@/lib/utils/baseball";
import { POSITIONS, formatPositionLabel } from "@/lib/constants/baseball";
import { buildPositionHistory, formatPositionHistory } from "@/lib/scorebook/fielding-timeline";
import { formatTimeHm } from "@/lib/utils/datetime";
import { getUnplayedFinalHalf, isUnplayedCell } from "@/lib/utils/inning-scores";
import {
  buildBattingOrder,
  buildPitchingOrder,
  sortByPlayerOrder,
  type StatOrderPlay,
} from "@/lib/utils/game-stat-order";
import {
  getGameTypeLabel,
  getGameTypeVariant,
  GAME_RESULT_CONFIG,
} from "@/lib/constants/game-labels";
import type { Game, GameLineup, PlayerGameStats, InningScore } from "@/types";
import type { Substitution } from "@/types/scorebook";

export default function GameDetailPage() {
  const params = useParams();
  const gameId = params.gameId as string;
  const router = useRouter();
  const { currentMembership } = useCurrentTeam();
  const { hasPermission } = usePermission(currentMembership?.permission_group ?? null, currentMembership?.is_admin ?? false);
  const [game, setGame] = useState<Game | null>(null);
  const [lineups, setLineups] = useState<GameLineup[]>([]);
  const [stats, setStats] = useState<PlayerGameStats[]>([]);
  // 成績表の並び順（打順・途中出場・登板順）の決定に使う選手交代とプレーの記録
  const [substitutions, setSubstitutions] = useState<Substitution[]>([]);
  const [opponentPlays, setOpponentPlays] = useState<StatOrderPlay[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // 試合削除の2段階確認: 0 = 初期状態、1 = 第1確認表示中、2 = 第2確認（最終）表示中
  const [deleteStep, setDeleteStep] = useState<0 | 1 | 2>(0);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const canEdit = hasPermission(["director", "vice_president", "coach"]);
  const canEditGame = hasPermission(["director", "coach"]);

  const handleDelete = async () => {
    setIsDeleting(true);
    setDeleteError(null);
    try {
      await deleteGame(gameId);
      router.push("/games");
    } catch (err) {
      // 全画面エラーにせず削除セクション内に表示し、画面上の他の操作は続けられるようにする
      setDeleteError(`試合の削除に失敗しました: ${getErrorMessage(err)}`);
      setIsDeleting(false);
      setDeleteStep(0);
    }
  };

  useEffect(() => {
    const load = async () => {
      // 成績表の並び順のための記録は取得できなくても画面は表示する（取得できなければ今までの並び順のまま）
      const orderDataPromise = Promise.all([
        getSubstitutions(gameId),
        getOpponentPlayPitchers(gameId),
      ]).catch((): [Substitution[], StatOrderPlay[]] => [[], []]);
      try {
        const [gameData, lineupData, statsData, [subsData, playsData]] = await Promise.all([
          getGame(gameId),
          getGameLineups(gameId),
          getGameStats(gameId),
          orderDataPromise,
        ]);
        setGame(gameData);
        setLineups(lineupData);
        setStats(statsData);
        setSubstitutions(subsData);
        setOpponentPlays(playsData);
      } catch {
        setError("試合データの取得に失敗しました");
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [gameId]);

  if (isLoading) return <Loading className="min-h-screen" />;
  if (error) return <ErrorDisplay message={error} />;
  if (!game) return <ErrorDisplay message="試合が見つかりません" />;

  const resultConfig = game.result ? GAME_RESULT_CONFIG[game.result] : null;

  // 実施されなかった最終回裏（後攻がリードして裏の攻撃なし）は 0 ではなく「×」で表示する
  const unplayedHalf = getUnplayedFinalHalf(game.inning_scores ?? [], game);
  const homeSide = game.is_home ? "team" : "opponent";

  // lineups から先発/途中出場を分離
  const starters = lineups.filter((l) => l.is_starter).sort((a, b) => (a.batting_order ?? 99) - (b.batting_order ?? 99));
  const substitutes = lineups.filter((l) => !l.is_starter);

  // 守備位置の変遷（守備位置の変更・途中出場。交代記録がなければスタメンの守備位置だけ）
  const positionHistory = buildPositionHistory(lineups, substitutions);
  // 守備位置のバッジ（番号。DH など番号のない守備位置は名前）と名前（"投手" など）
  const positionBadge = (code: string) => {
    const p = POSITIONS.find((x) => x.value === code);
    return p ? (p.number === null ? p.short : String(p.number)) : code;
  };
  const positionName = (code: string) => POSITIONS.find((x) => x.value === code)?.name ?? code;

  // 成績表の並び順: 打撃・守備は打順の順（途中出場の選手は交代した打順の枠で元の選手の下）、
  // 投手は登板した順。並び順に出てこない選手（手で追加した選手など）は最後に今までの順番のまま
  const battingOrderedStats = sortByPlayerOrder(stats, buildBattingOrder(lineups, substitutions));
  const fieldingStats = battingOrderedStats.filter(
    (s) => s.putouts > 0 || s.assists > 0 || s.errors > 0
  );

  // 投手成績のある選手（登板した順）
  const pitcherStats = sortByPlayerOrder(
    stats.filter((s) => s.innings_pitched > 0),
    buildPitchingOrder(lineups, opponentPlays)
  );

  // この試合の背番号（game_lineups.game_number があればそちら、なければ登録背番号）
  const gameNumberByPlayer = new Map<string, number>();
  for (const l of lineups) {
    if (l.game_number != null) gameNumberByPlayer.set(l.player_id, l.game_number);
  }
  const displayNumber = (playerId: string, fallback: number | null | undefined) =>
    gameNumberByPlayer.get(playerId) ?? fallback ?? "-";

  return (
    <div className="flex flex-col">
      {/* ヘッダー */}
      <div className="flex items-center justify-between border-b border-gray-200 bg-white px-4 py-3">
        <div className="flex items-center gap-2">
          <Link href="/games" className="flex min-h-[44px] min-w-[44px] items-center justify-center p-2">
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
          <h2 className="text-base font-bold text-gray-900">試合詳細</h2>
        </div>
        {canEditGame && (
          <Link href={`/games/${gameId}/edit`}>
            <Button variant="ghost" size="sm" className="gap-1 text-xs">
              <Pencil className="h-4 w-4" />
              編集
            </Button>
          </Link>
        )}
      </div>

      <div className="space-y-4 p-4">
        {/* スコアボード */}
        <Card>
          <CardContent className="p-4">
            {game.status === "in_progress" && (
              <div className="mb-2 flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-full bg-green-500 animate-pulse" />
                <span className="text-xs font-medium text-green-600">試合中</span>
              </div>
            )}
            <div className="mb-3 flex items-center gap-2">
              <Badge variant={getGameTypeVariant(game.game_type)}>
                {getGameTypeLabel(game.game_type)}
              </Badge>
              {game.tournament_name && (
                <span className="min-w-0 truncate text-xs font-medium text-gray-700">
                  {game.tournament_name}
                </span>
              )}
              <span className="shrink-0 text-xs text-gray-500">
                {game.game_date}
                {game.start_time && ` ${formatTimeHm(game.start_time)}`}
              </span>
              {resultConfig && (
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-bold ${resultConfig.bg} ${resultConfig.color}`}
                >
                  {resultConfig.longLabel}
                </span>
              )}
            </div>

            <div className="flex items-center justify-center gap-6 py-4">
              <div className="text-center">
                <div className="text-xs text-gray-500">自チーム</div>
                <div className="text-4xl font-bold text-gray-900">
                  {game.score_team ?? "-"}
                </div>
              </div>
              <div className="text-lg font-bold text-gray-400">-</div>
              <div className="text-center">
                <div className="text-xs text-gray-500">
                  {game.opponent_name}
                </div>
                <div className="text-4xl font-bold text-gray-900">
                  {game.score_opponent ?? "-"}
                </div>
              </div>
            </div>

            {game.venue && (
              <div className="text-center text-xs text-gray-400">
                {game.venue}
              </div>
            )}

            {/* イニングスコア */}
            {game.inning_scores && game.inning_scores.length > 0 && (
              <div className="mt-4 overflow-x-auto border-t border-gray-100 pt-3">
                <table className="w-full text-center text-xs">
                  <thead>
                    <tr className="border-b border-gray-200">
                      <th scope="col" className="px-2 py-1.5 text-left font-medium text-gray-500">
                        &nbsp;
                      </th>
                      {game.inning_scores.map((is: InningScore) => (
                        <th
                          key={is.inning}
                          scope="col"
                          className="min-w-[24px] px-1 py-1.5 font-medium text-gray-500"
                        >
                          {is.inning}
                        </th>
                      ))}
                      <th scope="col" className="min-w-[32px] px-2 py-1.5 font-bold text-gray-700">
                        計
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {/* 先攻（上段） */}
                    <tr className="border-b border-gray-100">
                      <th scope="row" className="whitespace-nowrap px-2 py-1.5 text-left text-xs font-medium text-gray-700">
                        {game.is_home ? game.opponent_name : "自チーム"}
                      </th>
                      {game.inning_scores.map((is: InningScore) => (
                        <td key={is.inning} className="px-1 py-1.5 text-gray-900">
                          {game.is_home ? is.score_opponent : is.score_team}
                        </td>
                      ))}
                      <td className="px-2 py-1.5 font-bold text-gray-900">
                        {game.is_home
                          ? game.score_opponent ?? game.inning_scores.reduce((sum: number, is: InningScore) => sum + is.score_opponent, 0)
                          : game.score_team ?? game.inning_scores.reduce((sum: number, is: InningScore) => sum + is.score_team, 0)}
                      </td>
                    </tr>
                    {/* 後攻（下段）。実施されなかった最終回裏は「×」 */}
                    <tr>
                      <th scope="row" className="whitespace-nowrap px-2 py-1.5 text-left text-xs font-medium text-gray-700">
                        {game.is_home ? "自チーム" : game.opponent_name}
                      </th>
                      {game.inning_scores.map((is: InningScore) =>
                        isUnplayedCell(unplayedHalf, is.inning, homeSide) ? (
                          <td key={is.inning} className="px-1 py-1.5 text-gray-400">
                            ×
                          </td>
                        ) : (
                          <td key={is.inning} className="px-1 py-1.5 text-gray-900">
                            {game.is_home ? is.score_team : is.score_opponent}
                          </td>
                        )
                      )}
                      <td className="px-2 py-1.5 font-bold text-gray-900">
                        {game.is_home
                          ? game.score_team ?? game.inning_scores.reduce((sum: number, is: InningScore) => sum + is.score_team, 0)
                          : game.score_opponent ?? game.inning_scores.reduce((sum: number, is: InningScore) => sum + is.score_opponent, 0)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        {/* スタメン */}
        {starters.length > 0 && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">スタメン・打順</CardTitle>
            </CardHeader>
            <CardContent className="px-2 pb-4">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-gray-200">
                    <th scope="col" className="w-8 px-2 py-1.5 text-center font-medium text-gray-500">
                      打順
                    </th>
                    <th scope="col" className="px-2 py-1.5 text-left font-medium text-gray-500">
                      守備位置
                    </th>
                    <th scope="col" className="px-2 py-1.5 text-left font-medium text-gray-500">
                      選手名
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {starters.map((p) => {
                    const playerData = p.players;
                    const posShort = p.position ? positionBadge(p.position) : null;
                    const posLabel = p.position && posShort !== positionName(p.position) ? positionName(p.position) : null;
                    // スタメンの後に守備位置が変わっていれば、変遷を表示する
                    const stints = positionHistory.get(p.player_id) ?? [];
                    const changes = stints.length > 1 ? formatPositionHistory(stints.slice(1)) : null;
                    return (
                      <tr key={p.id} className="border-b border-gray-50">
                        <td className="px-2 py-2 text-center">
                          <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-green-600 text-xs font-bold text-white">
                            {p.batting_order ?? "-"}
                          </span>
                        </td>
                        <td className="px-2 py-2">
                          {posShort ? (
                            <div className="flex items-center gap-1">
                              <span
                                className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-full bg-green-100 px-1 text-[10px] font-bold text-green-700"
                                aria-hidden={posLabel ? true : undefined}
                              >
                                {posShort}
                              </span>
                              {posLabel && (
                                <span className="text-xs text-gray-600">
                                  <span className="sr-only">{posShort} </span>
                                  {posLabel}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-gray-400">-</span>
                          )}
                          {changes && (
                            <p className="mt-0.5 text-[10px] leading-tight text-blue-700">→ {changes}</p>
                          )}
                        </td>
                        <td className="px-2 py-2">
                          <span className="font-medium text-gray-900">
                            {playerData?.name ?? "不明"}
                          </span>
                          <span className="ml-1 text-gray-400">
                            #{p.game_number ?? playerData?.number ?? "-"}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </CardContent>
          </Card>
        )}

        {/* 控え・途中出場 */}
        {substitutes.length > 0 && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">控え・途中出場</CardTitle>
            </CardHeader>
            <CardContent className="px-3 pb-4">
              <div className="flex flex-wrap gap-2">
                {substitutes.map((p) => {
                  const playerData = p.players;
                  const posShort = p.position ? formatPositionLabel(p.position) : null;
                  // 途中出場した選手の守備位置（変遷）。交代記録がなければ登録した守備位置
                  const stints = positionHistory.get(p.player_id);
                  const entered = stints ? formatPositionHistory(stints) : null;
                  return (
                    <div
                      key={p.id}
                      className="flex flex-wrap items-center gap-1 rounded-full border border-gray-200 bg-gray-50 px-3 py-1"
                    >
                      {posShort && (
                        <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-gray-200 px-1 text-[9px] font-bold text-gray-600">
                          {posShort}
                        </span>
                      )}
                      <span className="text-xs font-medium text-gray-800">
                        {playerData?.name ?? "不明"}
                      </span>
                      <span className="text-[10px] text-gray-400">
                        #{p.game_number ?? playerData?.number ?? "-"}
                      </span>
                      {entered && (
                        <span className="text-[10px] text-blue-700">出場: {entered}</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        )}

        {/* 打撃成績サマリー */}
        {stats.length > 0 && (
          <Card>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm">打撃成績</CardTitle>
                {canEdit && (
                  <Link href={`/games/${gameId}/stats`}>
                    <Button variant="ghost" size="sm" className="text-xs">
                      詳細入力 →
                    </Button>
                  </Link>
                )}
              </div>
            </CardHeader>
            <CardContent className="px-2 pb-4">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-gray-200">
                      <th scope="col" className="px-2 py-1.5 text-left font-medium text-gray-500">
                        選手
                      </th>
                      <th scope="col" className="px-2 py-1.5 text-center font-medium text-gray-500">
                        打数
                      </th>
                      <th scope="col" className="px-2 py-1.5 text-center font-medium text-gray-500">
                        安打
                      </th>
                      <th scope="col" className="px-2 py-1.5 text-center font-medium text-gray-500">
                        打点
                      </th>
                      <th scope="col" className="px-2 py-1.5 text-center font-medium text-gray-500">
                        四球
                      </th>
                      <th scope="col" className="px-2 py-1.5 text-center font-medium text-gray-500">
                        打率
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {battingOrderedStats.map((s) => {
                      const playerData = s.players;
                      return (
                        <tr key={s.id} className="border-b border-gray-50">
                          <td className="px-2 py-1.5">
                            <span className="font-medium text-gray-900">
                              {playerData?.name ?? "不明"}
                            </span>
                            <span className="ml-1 text-gray-400">
                              #{displayNumber(s.player_id, playerData?.number)}
                            </span>
                          </td>
                          <td className="px-2 py-1.5 text-center">{s.at_bats}</td>
                          <td className="px-2 py-1.5 text-center font-medium">
                            {s.hits}
                          </td>
                          <td className="px-2 py-1.5 text-center">{s.rbis}</td>
                          <td className="px-2 py-1.5 text-center">{s.walks}</td>
                          <td className="px-2 py-1.5 text-center font-medium text-green-700">
                            {formatRate3(calcBattingAverage(s.hits, s.at_bats))}
                          </td>
                        </tr>
                      );
                    })}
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
                      <th scope="col" className="px-2 py-1.5 text-left font-medium text-gray-500">投手</th>
                      <th scope="col" className="px-2 py-1.5 text-center font-medium text-gray-500">投球回</th>
                      <th scope="col" className="px-2 py-1.5 text-center font-medium text-gray-500">被安打</th>
                      <th scope="col" className="px-2 py-1.5 text-center font-medium text-gray-500">奪三振</th>
                      <th scope="col" className="px-2 py-1.5 text-center font-medium text-gray-500">四球</th>
                      <th scope="col" className="px-2 py-1.5 text-center font-medium text-gray-500">自責点</th>
                      <th scope="col" className="px-2 py-1.5 text-center font-medium text-gray-500">防御率</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pitcherStats.map((s) => {
                      const playerData = s.players;
                      return (
                        <tr key={s.id} className="border-b border-gray-50">
                          <td className="px-2 py-1.5">
                            <span className="font-medium text-gray-900">
                              {playerData?.name ?? "不明"}
                            </span>
                            <span className="ml-1 text-gray-400">
                              #{displayNumber(s.player_id, playerData?.number)}
                            </span>
                            {s.is_winning_pitcher && <span className="ml-1 text-green-600">(勝)</span>}
                            {s.is_losing_pitcher && <span className="ml-1 text-red-600">(敗)</span>}
                          </td>
                          <td className="px-2 py-1.5 text-center">{formatInningsPitched(s.innings_pitched)}</td>
                          <td className="px-2 py-1.5 text-center">{s.hits_allowed}</td>
                          <td className="px-2 py-1.5 text-center">{s.strikeouts_pitched}</td>
                          <td className="px-2 py-1.5 text-center">{s.walks_allowed}</td>
                          <td className="px-2 py-1.5 text-center">{s.earned_runs}</td>
                          {/* 防御率はこの試合の規定イニング（total_innings）基準。スコアシートと同じ計算 */}
                          <td className="px-2 py-1.5 text-center font-medium text-green-700">
                            {formatRate2(calcERA(s.earned_runs, s.innings_pitched, game?.total_innings ?? 7))}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}

        {/* 守備成績 */}
        {fieldingStats.length > 0 && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">守備成績</CardTitle>
            </CardHeader>
            <CardContent className="px-2 pb-4">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-gray-200">
                      <th scope="col" className="px-2 py-1.5 text-left font-medium text-gray-500">選手</th>
                      <th scope="col" className="px-2 py-1.5 text-center font-medium text-gray-500">刺殺</th>
                      <th scope="col" className="px-2 py-1.5 text-center font-medium text-gray-500">補殺</th>
                      <th scope="col" className="px-2 py-1.5 text-center font-medium text-gray-500">失策</th>
                    </tr>
                  </thead>
                  <tbody>
                    {fieldingStats.map((s) => {
                      const playerData = s.players;
                      return (
                        <tr key={s.id} className="border-b border-gray-50">
                          <td className="px-2 py-1.5 font-medium text-gray-900">
                            {playerData?.name ?? "不明"}
                          </td>
                          <td className="px-2 py-1.5 text-center">{s.putouts}</td>
                          <td className="px-2 py-1.5 text-center">{s.assists}</td>
                          <td className="px-2 py-1.5 text-center">{s.errors}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}

        {/* メモ */}
        {game.notes && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">メモ</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-gray-700">{game.notes}</p>
            </CardContent>
          </Card>
        )}

        {/* アクションボタン */}
        <div className="grid grid-cols-2 gap-3">
          {(!game.status || game.status === "scheduled") && canEditGame && (
            <Link href={`/games/${gameId}/live`} className="col-span-2">
              <Button className="w-full text-sm bg-green-600 hover:bg-green-700">
                試合開始
              </Button>
            </Link>
          )}
          {game.status === "in_progress" && canEditGame && (
            <Link href={`/games/${gameId}/live`} className="col-span-2">
              <Button className="w-full text-sm bg-blue-600 hover:bg-blue-700">
                試合を続ける
              </Button>
            </Link>
          )}
          {game.status === "completed" && (
            <Link href={`/games/${gameId}/scoresheet`}>
              <Button variant="outline" className="w-full text-sm">
                スコアシート
              </Button>
            </Link>
          )}
          <Link href={`/games/${gameId}/scorebook`}>
            <Button variant="outline" className="w-full text-sm">
              スコアブック
            </Button>
          </Link>
          {canEdit && (
            <Link href={`/games/${gameId}/stats`}>
              <Button variant="outline" className="w-full text-sm">
                成績入力・編集
              </Button>
            </Link>
          )}
        </div>

        {/* 試合の削除（編集権限のあるメンバーのみ・2段階確認） */}
        {canEditGame && (
          <div className="mt-8 border-t border-gray-200 pt-6">
            {deleteStep === 0 && (
              <Button
                variant="outline"
                className="w-full text-sm text-red-600 border-red-200 hover:bg-red-50 hover:text-red-700"
                onClick={() => setDeleteStep(1)}
                disabled={isDeleting}
              >
                この試合を削除
              </Button>
            )}
            {deleteStep === 1 && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-4">
                <p className="text-sm font-medium text-red-700">
                  試合データ（スコア・成績・プレー記録）がすべて削除されます。削除しますか？
                </p>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <Button variant="outline" className="text-sm" onClick={() => setDeleteStep(0)}>
                    キャンセル
                  </Button>
                  <Button
                    variant="outline"
                    className="text-sm text-red-600 border-red-300 hover:bg-red-100 hover:text-red-700"
                    onClick={() => setDeleteStep(2)}
                  >
                    削除する
                  </Button>
                </div>
              </div>
            )}
            {deleteStep === 2 && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-4">
                <p className="text-sm font-bold text-red-700">
                  この操作は取り消せません。本当に削除しますか？
                </p>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <Button
                    variant="outline"
                    className="text-sm"
                    onClick={() => setDeleteStep(0)}
                    disabled={isDeleting}
                  >
                    キャンセル
                  </Button>
                  <Button
                    variant="destructive"
                    className="text-sm"
                    onClick={handleDelete}
                    disabled={isDeleting}
                  >
                    {isDeleting ? "削除中..." : "完全に削除する"}
                  </Button>
                </div>
              </div>
            )}
            {deleteError && (
              <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">
                {deleteError}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
