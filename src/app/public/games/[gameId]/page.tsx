import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import ShareButtons from "./share-buttons";
import ScoresheetGrid, {
  type ScoresheetLineupEntry,
} from "@/components/scorebook/ScoresheetGrid";
import ScoresheetLegend from "@/components/scorebook/ScoresheetLegend";
import type { InningScore, PublicGamePayload, PublicGameRow } from "@/types";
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
import { formatPublicPlayerName } from "@/lib/utils/public-player";
import { sortByPlayerOrder } from "@/lib/utils/game-stat-order";
import { getPublicGameData } from "@/lib/supabase/public-game";
import { PUBLIC_PAGE_CONTAINER_CLASS } from "@/lib/constants/public-page";

// ============================================================
// 型定義
// ============================================================

/** 表示用の公開試合データ（inning_scores を正規化済み） */
interface PublicGameData extends Omit<PublicGamePayload, "game"> {
  game: Omit<PublicGameRow, "inning_scores"> & { inning_scores: InningScore[] };
}

// ============================================================
// ヘルパー
// ============================================================

const RESULT_LABEL: Record<string, { label: string; color: string }> = {
  win: { label: "勝ち", color: "text-green-700" },
  lose: { label: "負け", color: "text-red-700" },
  draw: { label: "引分", color: "text-gray-700" },
};

/**
 * 公開試合のデータを取得する（generateMetadata とページ本体で1リクエストにつき1回だけ取得する）
 * 自分の API を HTTP で呼ばず、同じ取得処理（/api/public/games/[gameId] と共通）を直接呼ぶ
 * （本番では呼び先の URL に届かず 404 になっていたため）
 */
const fetchGameData = cache(async (gameId: string): Promise<PublicGameData | null> => {
  try {
    const data = await getPublicGameData(gameId);
    if (!data) return null;
    // 取得境界で inning_scores を正規化する（旧形式のオブジェクトが混在するため）
    return {
      ...data,
      game: { ...data.game, inning_scores: normalizeInningScores(data.game.inning_scores) },
    };
  } catch {
    return null;
  }
});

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
  const teamName = team.name;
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

  const { game, team, lineups, stats, summary, stat_order: statOrder } = data;
  // 公開 API は自チームの攻撃のプレーだけを返す（相手打席＝守備時の記録は含まない）
  const plays = data.plays;
  const teamName = team.name;
  const inningScores = game.inning_scores;
  // 実施されなかった最終回裏（後攻がリードして裏の攻撃なし）は 0 ではなく「×」で表示する
  const unplayedHalf = getUnplayedFinalHalf(inningScores, game);
  // 個人成績（スコアシート・打撃成績・投手成績）はチームの設定がオンのときだけ表示する。
  // オフのときは公開 API も個人成績のデータを返さない（ここは表示側の二重の確認）
  const showPlayerStats = team.show_player_stats;

  const resultConfig = game.result ? RESULT_LABEL[game.result] : null;

  // 打撃成績（stats 優先）。打順の順（途中出場の選手は交代した打順の枠で元の選手の下）に並べ、
  // 並び順に出てこない選手は最後に元の順番のまま。打順の欄は出場登録の打順（途中出場の選手は「-」）
  const battingStats = showPlayerStats
    ? sortByPlayerOrder(
        stats.filter((s) => s.at_bats > 0 || s.hits > 0 || s.walks > 0),
        statOrder.batting
      ).map((s) => {
        const batting_order =
          lineups.find((l) => l.player_id === s.player_id)?.batting_order ?? 99;
        return { ...s, batting_order };
      })
    : [];

  // 投手成績（登板した順）
  const pitcherStats = showPlayerStats
    ? sortByPlayerOrder(
        stats.filter((s) => s.innings_pitched > 0 || s.pitches_thrown > 0),
        statOrder.pitching
      )
    : [];

  // 安打数・失策数（チーム合計。個人成績の設定にかかわらずサーバー側で数えたもの）
  const totalHits = summary.hits;
  const totalErrors = summary.errors;

  const shareTitle = `${teamName} vs ${game.opponent_name} 試合結果 ${game.score_team ?? 0}-${game.score_opponent ?? 0}`;

  // 早稲田式スコアシート用データ変換
  // plays → PlayByPlay[] に変換（公開APIはDBカラム名そのままを返すため正規化する）
  const playByPlays: PlayByPlay[] = (showPlayerStats ? plays : []).map((p, i) => ({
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
    // スコアシートで牽制悪送球（KE）の進んだ塁を求めるのに使う。取得できなければ空（KE は左上に表示）
    runners_before: p.runners_before ?? { first: null, second: null, third: null },
    runners_after: p.runners_after ?? { first: null, second: null, third: null },
    // スコアシートの牽制死のアウトカウント（Ⅰ・Ⅱ・Ⅲ）に使う。取得できなければ 0（表示しない）
    outs_after: p.outs_after ?? 0,
    score_team_after: 0,
    score_opponent_after: 0,
    rbis: p.rbi ?? 0,
    pitch_count: 0,
    fielding_sequence: p.fielding_sequence ?? p.result_detail ?? undefined,
    error_by: p.error_by ?? undefined,
  }));

  // lineups → スコアシートの出場登録に変換
  const gameLineups: ScoresheetLineupEntry[] = lineups.map((l) => ({
    player_id: l.player_id,
    batting_order: l.batting_order ?? undefined,
    is_starter: true,
    // 選手名を表示しない設定（name が null）では「#背番号」（背番号もなければ「選手」）を名前欄に出し、
    // 背番号欄は空にする（「#5 #5」と重ねない）。ScoresheetGrid は number が null なら背番号を表示しない
    players: {
      name: formatPublicPlayerName(l.players),
      number: l.players?.name ? l.players.number : null,
    },
  }));

  // 守備位置の変遷（サーバー側で交代記録から求めたもの。スコアシートに "1投→8中(4回)" のように表示する）
  const positionHistory = new Map(
    lineups.flatMap((l) => (l.position_history ? [[l.player_id, l.position_history] as const] : []))
  );

  // 勝敗集計（この画面は1試合なので wins/losses/draws は不使用）

  return (
    <div className="min-h-screen bg-gray-50">
      {/* ヘッダー */}
      <div className="bg-white py-4 shadow-sm">
        <div className={PUBLIC_PAGE_CONTAINER_CLASS}>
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

      <div className={`${PUBLIC_PAGE_CONTAINER_CLASS} space-y-4 py-4`}>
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
                positionHistory={positionHistory}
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
                            {formatPublicPlayerName(s.players)}
                          </span>
                          {/* 名前を表示しているときだけ背番号を添える（名前がなければ名前欄が「#背番号」） */}
                          {s.players?.name && (
                            <span className="ml-1 text-gray-400">
                              #{s.players.number ?? "-"}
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
                            {formatPublicPlayerName(s.players)}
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
