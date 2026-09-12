"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { usePermission } from "@/hooks/usePermission";
import {
  getGame,
  getGameLineups,
  getGameStats,
  updateGame,
  upsertPlayerGameStats,
} from "@/lib/supabase/queries/games";
import { autoDetectBestPlays } from "@/lib/supabase/queries/kids";
import { getErrorMessage } from "@/lib/supabase/error-handler";
import type { Game, GameResult } from "@/types";

type StatsTab = "batting" | "pitching" | "fielding";

interface PlayerInfo {
  id: string;
  name: string;
  number: number;
}

interface BattingInput {
  at_bats: string;
  hits: string;
  doubles: string;
  triples: string;
  home_runs: string;
  rbis: string;
  walks: string;
  strikeouts: string;
  stolen_bases: string;
  sacrifice_hits: string;
}

interface PitchingInput {
  innings_pitched: string;
  hits_allowed: string;
  strikeouts_pitched: string;
  walks_allowed: string;
  earned_runs: string;
  is_winning_pitcher: boolean;
  is_losing_pitcher: boolean;
}

interface FieldingInput {
  putouts: string;
  assists: string;
  errors: string;
}

const emptyBatting: BattingInput = {
  at_bats: "",
  hits: "",
  doubles: "",
  triples: "",
  home_runs: "",
  rbis: "",
  walks: "",
  strikeouts: "",
  stolen_bases: "",
  sacrifice_hits: "",
};

const emptyPitching: PitchingInput = {
  innings_pitched: "",
  hits_allowed: "",
  strikeouts_pitched: "",
  walks_allowed: "",
  earned_runs: "",
  is_winning_pitcher: false,
  is_losing_pitcher: false,
};

const emptyFielding: FieldingInput = {
  putouts: "",
  assists: "",
  errors: "",
};

export default function GameStatsPage() {
  const params = useParams();
  const gameId = params.gameId as string;
  const { currentTeam, currentMembership, isLoading: teamLoading } = useCurrentTeam();
  const { hasPermission } = usePermission(currentMembership?.permission_group ?? null, currentMembership?.is_admin ?? false);
  const [game, setGame] = useState<Game | null>(null);
  const [players, setPlayers] = useState<PlayerInfo[]>([]);
  // 試合のスコア（成績と合わせて games.score_team / score_opponent / result を更新する）
  const [scoreTeam, setScoreTeam] = useState("");
  const [scoreOpponent, setScoreOpponent] = useState("");
  const [activeTab, setActiveTab] = useState<StatsTab>("batting");
  const [selectedPlayer, setSelectedPlayer] = useState<string>("");
  const [battingStats, setBattingStats] = useState<Record<string, BattingInput>>({});
  const [pitchingStats, setPitchingStats] = useState<Record<string, PitchingInput>>({});
  const [fieldingStats, setFieldingStats] = useState<Record<string, FieldingInput>>({});
  const [isPitcher, setIsPitcher] = useState<Record<string, boolean>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const canEdit = hasPermission(["director", "vice_president", "coach"]);

  useEffect(() => {
    const load = async () => {
      try {
        const [gameData, lineups, existingStats] = await Promise.all([
          getGame(gameId),
          getGameLineups(gameId),
          getGameStats(gameId),
        ]);
        setGame(gameData);
        setScoreTeam(gameData.score_team != null ? String(gameData.score_team) : "");
        setScoreOpponent(gameData.score_opponent != null ? String(gameData.score_opponent) : "");

        // ラインナップから選手情報を取得（この試合の背番号があればそちらを表示）
        const playerList: PlayerInfo[] = [];
        const seen = new Set<string>();
        for (const l of lineups) {
          const pd = l.players;
          if (!pd || seen.has(l.player_id)) continue;
          seen.add(l.player_id);
          playerList.push({ id: pd.id, name: pd.name, number: l.game_number ?? pd.number });
        }
        // ラインナップ外でも成績が登録済みの選手（AI解析での登録など）は編集対象に含める
        for (const st of existingStats) {
          if (seen.has(st.player_id)) continue;
          seen.add(st.player_id);
          playerList.push({
            id: st.player_id,
            name: st.players?.name ?? "不明",
            number: st.players?.number ?? 0,
          });
        }
        setPlayers(playerList);
        if (playerList.length > 0) setSelectedPlayer(playerList[0].id);

        // 既存成績があれば初期値に反映
        const bStats: Record<string, BattingInput> = {};
        const pStats: Record<string, PitchingInput> = {};
        const fStats: Record<string, FieldingInput> = {};
        const pitcherFlags: Record<string, boolean> = {};

        for (const p of playerList) {
          const existing = existingStats.find((s) => s.player_id === p.id);
          if (existing) {
            bStats[p.id] = {
              at_bats: existing.at_bats ? String(existing.at_bats) : "",
              hits: existing.hits ? String(existing.hits) : "",
              doubles: existing.doubles ? String(existing.doubles) : "",
              triples: existing.triples ? String(existing.triples) : "",
              home_runs: existing.home_runs ? String(existing.home_runs) : "",
              rbis: existing.rbis ? String(existing.rbis) : "",
              walks: existing.walks ? String(existing.walks) : "",
              strikeouts: existing.strikeouts ? String(existing.strikeouts) : "",
              stolen_bases: existing.stolen_bases ? String(existing.stolen_bases) : "",
              sacrifice_hits: existing.sacrifice_hits ? String(existing.sacrifice_hits) : "",
            };
            pStats[p.id] = {
              innings_pitched: existing.innings_pitched ? String(existing.innings_pitched) : "",
              hits_allowed: existing.hits_allowed ? String(existing.hits_allowed) : "",
              strikeouts_pitched: existing.strikeouts_pitched ? String(existing.strikeouts_pitched) : "",
              walks_allowed: existing.walks_allowed ? String(existing.walks_allowed) : "",
              earned_runs: existing.earned_runs ? String(existing.earned_runs) : "",
              is_winning_pitcher: existing.is_winning_pitcher,
              is_losing_pitcher: existing.is_losing_pitcher,
            };
            fStats[p.id] = {
              putouts: existing.putouts ? String(existing.putouts) : "",
              assists: existing.assists ? String(existing.assists) : "",
              errors: existing.errors ? String(existing.errors) : "",
            };
            pitcherFlags[p.id] = existing.innings_pitched > 0;
          } else {
            bStats[p.id] = { ...emptyBatting };
            pStats[p.id] = { ...emptyPitching };
            fStats[p.id] = { ...emptyFielding };
            pitcherFlags[p.id] = false;
          }
        }

        setBattingStats(bStats);
        setPitchingStats(pStats);
        setFieldingStats(fStats);
        setIsPitcher(pitcherFlags);
      } catch {
        setError("データの取得に失敗しました");
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [gameId]);

  const updateBatting = (playerId: string, field: keyof BattingInput, value: string) => {
    setBattingStats((prev) => ({
      ...prev,
      [playerId]: { ...prev[playerId], [field]: value },
    }));
  };

  const updatePitching = (playerId: string, field: keyof PitchingInput, value: string | boolean) => {
    setPitchingStats((prev) => ({
      ...prev,
      [playerId]: { ...prev[playerId], [field]: value },
    }));
  };

  const updateFielding = (playerId: string, field: keyof FieldingInput, value: string) => {
    setFieldingStats((prev) => ({
      ...prev,
      [playerId]: { ...prev[playerId], [field]: value },
    }));
  };

  const handleSave = async () => {
    if (!currentTeam) return;
    setIsSaving(true);
    setSaveMessage(null);
    setError(null);
    try {
      for (const p of players) {
        const b = battingStats[p.id];
        const f = fieldingStats[p.id];
        const pitchData = isPitcher[p.id] ? pitchingStats[p.id] : null;

        await upsertPlayerGameStats({
          game_id: gameId,
          team_id: currentTeam.id,
          player_id: p.id,
          at_bats: b.at_bats ? parseInt(b.at_bats) : 0,
          hits: b.hits ? parseInt(b.hits) : 0,
          doubles: b.doubles ? parseInt(b.doubles) : 0,
          triples: b.triples ? parseInt(b.triples) : 0,
          home_runs: b.home_runs ? parseInt(b.home_runs) : 0,
          rbis: b.rbis ? parseInt(b.rbis) : 0,
          walks: b.walks ? parseInt(b.walks) : 0,
          strikeouts: b.strikeouts ? parseInt(b.strikeouts) : 0,
          stolen_bases: b.stolen_bases ? parseInt(b.stolen_bases) : 0,
          sacrifice_hits: b.sacrifice_hits ? parseInt(b.sacrifice_hits) : 0,
          putouts: f.putouts ? parseInt(f.putouts) : 0,
          assists: f.assists ? parseInt(f.assists) : 0,
          errors: f.errors ? parseInt(f.errors) : 0,
          innings_pitched: pitchData?.innings_pitched ? parseFloat(pitchData.innings_pitched) : 0,
          hits_allowed: pitchData?.hits_allowed ? parseInt(pitchData.hits_allowed) : 0,
          strikeouts_pitched: pitchData?.strikeouts_pitched ? parseInt(pitchData.strikeouts_pitched) : 0,
          walks_allowed: pitchData?.walks_allowed ? parseInt(pitchData.walks_allowed) : 0,
          earned_runs: pitchData?.earned_runs ? parseInt(pitchData.earned_runs) : 0,
          is_winning_pitcher: pitchData?.is_winning_pitcher ?? false,
          is_losing_pitcher: pitchData?.is_losing_pitcher ?? false,
        });
      }
      // ベストプレー自動ピックアップ（失敗しても成績保存には影響させない）
      try {
        await autoDetectBestPlays(gameId, currentTeam.id);
      } catch (detectError) {
        console.error("ベストプレー自動検出に失敗しました:", detectError);
      }

      // 試合のスコア・勝敗を更新（両方入力されているときのみ。成績の保存とは切り離してエラーを扱う）
      const st = scoreTeam === "" ? null : parseInt(scoreTeam, 10);
      const so = scoreOpponent === "" ? null : parseInt(scoreOpponent, 10);
      if (st != null && so != null && !isNaN(st) && !isNaN(so)) {
        const result: GameResult = st > so ? "win" : st < so ? "lose" : "draw";
        try {
          const updated = await updateGame(gameId, {
            score_team: st,
            score_opponent: so,
            result,
          });
          setGame(updated);
        } catch (scoreError) {
          setError(
            `成績は保存しましたが、スコアの更新に失敗しました: ${getErrorMessage(scoreError)}`
          );
          return;
        }
      }

      setSaveMessage("成績を保存しました");
      setTimeout(() => setSaveMessage(null), 3000);
    } catch {
      setError("成績の保存に失敗しました");
    } finally {
      setIsSaving(false);
    }
  };

  // 成績からスコアを再計算する（自チーム: 打点合計、相手: 投手の自責点合計）。
  // エラー・暴投などによる得点は打点・自責点に含まれないため、手動で補正できるよう入力欄に反映するだけにする
  const totalRbis = players.reduce(
    (sum, p) => sum + (parseInt(battingStats[p.id]?.rbis || "0", 10) || 0),
    0
  );
  const totalEarnedRuns = players.reduce(
    (sum, p) =>
      sum + (isPitcher[p.id] ? parseInt(pitchingStats[p.id]?.earned_runs || "0", 10) || 0 : 0),
    0
  );
  const applyScoreFromStats = () => {
    setScoreTeam(String(totalRbis));
    setScoreOpponent(String(totalEarnedRuns));
  };

  const tabs: { key: StatsTab; label: string }[] = [
    { key: "batting", label: "打撃" },
    { key: "pitching", label: "投手" },
    { key: "fielding", label: "守備" },
  ];

  if (teamLoading || isLoading) return <Loading className="min-h-screen" />;
  if (!canEdit) return <ErrorDisplay message="成績入力の権限がありません" />;
  if (players.length === 0) {
    return (
      <div className="flex flex-col">
        <div className="flex items-center gap-2 border-b border-gray-200 bg-white px-4 py-3">
          <Link href={`/games/${gameId}`} className="p-1">
            <svg className="h-5 w-5 text-gray-600" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
            </svg>
          </Link>
          <h2 className="text-base font-bold text-gray-900">成績入力・編集</h2>
        </div>
        <div className="p-4 text-center text-sm text-gray-400">
          出場メンバーが登録されていません。試合登録画面でラインナップを設定してください。
        </div>
      </div>
    );
  }

  const player = players.find((p) => p.id === selectedPlayer) ?? players[0];

  return (
    <div className="flex flex-col">
      {/* ヘッダー */}
      <div className="flex items-center gap-2 border-b border-gray-200 bg-white px-4 py-3">
        <Link href={`/games/${gameId}`} className="p-1">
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
        <h2 className="text-base font-bold text-gray-900">成績入力・編集</h2>
      </div>

      {/* タブ */}
      <div className="flex border-b border-gray-200 bg-white">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`flex-1 py-2.5 text-center text-sm font-medium transition-colors ${
              activeTab === tab.key
                ? "border-b-2 border-green-600 text-green-600"
                : "text-gray-500 hover:text-gray-700"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="space-y-4 p-4">
        {saveMessage && (
          <div className="rounded-lg bg-green-50 p-3 text-xs text-green-600">
            {saveMessage}
          </div>
        )}
        {error && (
          <div className="rounded-lg bg-red-50 p-3 text-xs text-red-600">
            {error}
          </div>
        )}

        {/* スコア（保存時に試合の得点・勝敗も更新する） */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">スコア</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="score-team" className="mb-1 block text-xs font-medium text-gray-500">
                  自チーム得点
                </label>
                <input
                  id="score-team"
                  type="number"
                  min="0"
                  inputMode="numeric"
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm"
                  value={scoreTeam}
                  onChange={(e) => setScoreTeam(e.target.value)}
                  placeholder="0"
                />
              </div>
              <div>
                <label htmlFor="score-opponent" className="mb-1 block text-xs font-medium text-gray-500">
                  {game?.opponent_name ? `${game.opponent_name} 得点` : "相手得点"}
                </label>
                <input
                  id="score-opponent"
                  type="number"
                  min="0"
                  inputMode="numeric"
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm"
                  value={scoreOpponent}
                  onChange={(e) => setScoreOpponent(e.target.value)}
                  placeholder="0"
                />
              </div>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <p className="text-[11px] text-gray-400">
                打点合計 {totalRbis} / 自責点合計 {totalEarnedRuns}
              </p>
              <button
                type="button"
                onClick={applyScoreFromStats}
                className="min-h-[44px] rounded-md border border-gray-300 px-3 text-xs font-medium text-gray-700 hover:bg-gray-50"
              >
                成績から再計算
              </button>
            </div>
            <p className="mt-1 text-[11px] text-gray-400">
              再計算は打点合計を自チーム得点、投手の自責点合計を相手得点に入れます。
              エラーや暴投による得点は含まれないため、必要に応じて手で直してください。
            </p>
          </CardContent>
        </Card>

        {/* 選手選択 */}
        <select
          className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm"
          value={selectedPlayer}
          onChange={(e) => setSelectedPlayer(e.target.value)}
        >
          {players.map((p) => (
            <option key={p.id} value={p.id}>
              #{p.number} {p.name}
            </option>
          ))}
        </select>

        {/* 打撃成績 */}
        {activeTab === "batting" && battingStats[selectedPlayer] && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">
                打撃成績 - #{player.number} {player.name}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-3">
                {(
                  [
                    { key: "at_bats", label: "打数" },
                    { key: "hits", label: "安打" },
                    { key: "doubles", label: "二塁打" },
                    { key: "triples", label: "三塁打" },
                    { key: "home_runs", label: "本塁打" },
                    { key: "rbis", label: "打点" },
                    { key: "walks", label: "四球" },
                    { key: "strikeouts", label: "三振" },
                    { key: "stolen_bases", label: "盗塁" },
                    { key: "sacrifice_hits", label: "犠打" },
                  ] as { key: keyof BattingInput; label: string }[]
                ).map((field) => (
                  <div key={field.key}>
                    <label className="mb-1 block text-xs font-medium text-gray-500">
                      {field.label}
                    </label>
                    <input
                      type="number"
                      min="0"
                      className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm"
                      value={battingStats[selectedPlayer][field.key]}
                      onChange={(e) =>
                        updateBatting(selectedPlayer, field.key, e.target.value)
                      }
                      placeholder="0"
                    />
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {/* 投手成績 */}
        {activeTab === "pitching" && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">
                投手成績 - #{player.number} {player.name}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="mb-3">
                <label className="flex items-center gap-2 text-xs font-medium text-gray-700">
                  <input
                    type="checkbox"
                    checked={isPitcher[selectedPlayer] ?? false}
                    onChange={(e) =>
                      setIsPitcher((prev) => ({
                        ...prev,
                        [selectedPlayer]: e.target.checked,
                      }))
                    }
                    className="rounded"
                  />
                  投手として登板
                </label>
              </div>
              {isPitcher[selectedPlayer] && pitchingStats[selectedPlayer] && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    {(
                      [
                        { key: "innings_pitched", label: "投球回" },
                        { key: "hits_allowed", label: "被安打" },
                        { key: "strikeouts_pitched", label: "奪三振" },
                        { key: "walks_allowed", label: "与四球" },
                        { key: "earned_runs", label: "自責点" },
                      ] as { key: keyof PitchingInput; label: string }[]
                    ).map((field) => (
                      <div key={field.key}>
                        <label className="mb-1 block text-xs font-medium text-gray-500">
                          {field.label}
                        </label>
                        <input
                          type="number"
                          min="0"
                          step={field.key === "innings_pitched" ? "0.1" : "1"}
                          className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm"
                          value={pitchingStats[selectedPlayer][field.key] as string}
                          onChange={(e) =>
                            updatePitching(selectedPlayer, field.key, e.target.value)
                          }
                          placeholder="0"
                        />
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 flex gap-4">
                    <label className="flex items-center gap-2 text-xs font-medium text-gray-700">
                      <input
                        type="checkbox"
                        checked={pitchingStats[selectedPlayer].is_winning_pitcher}
                        onChange={(e) =>
                          updatePitching(selectedPlayer, "is_winning_pitcher", e.target.checked)
                        }
                        className="rounded"
                      />
                      勝利投手
                    </label>
                    <label className="flex items-center gap-2 text-xs font-medium text-gray-700">
                      <input
                        type="checkbox"
                        checked={pitchingStats[selectedPlayer].is_losing_pitcher}
                        onChange={(e) =>
                          updatePitching(selectedPlayer, "is_losing_pitcher", e.target.checked)
                        }
                        className="rounded"
                      />
                      敗戦投手
                    </label>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        )}

        {/* 守備成績 */}
        {activeTab === "fielding" && fieldingStats[selectedPlayer] && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">
                守備成績 - #{player.number} {player.name}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-3">
                {(
                  [
                    { key: "putouts", label: "刺殺" },
                    { key: "assists", label: "補殺" },
                    { key: "errors", label: "失策" },
                  ] as { key: keyof FieldingInput; label: string }[]
                ).map((field) => (
                  <div key={field.key}>
                    <label className="mb-1 block text-xs font-medium text-gray-500">
                      {field.label}
                    </label>
                    <input
                      type="number"
                      min="0"
                      className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm"
                      value={fieldingStats[selectedPlayer][field.key]}
                      onChange={(e) =>
                        updateFielding(
                          selectedPlayer,
                          field.key,
                          e.target.value
                        )
                      }
                      placeholder="0"
                    />
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {/* 全選手一括表示（打撃タブ時） */}
        {activeTab === "batting" && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">全選手打撃成績一覧</CardTitle>
            </CardHeader>
            <CardContent className="px-2 pb-4">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-gray-200">
                      <th className="px-1 py-1.5 text-left font-medium text-gray-500">
                        選手
                      </th>
                      <th className="px-1 py-1.5 text-center font-medium text-gray-500">
                        打数
                      </th>
                      <th className="px-1 py-1.5 text-center font-medium text-gray-500">
                        安打
                      </th>
                      <th className="px-1 py-1.5 text-center font-medium text-gray-500">
                        二
                      </th>
                      <th className="px-1 py-1.5 text-center font-medium text-gray-500">
                        三
                      </th>
                      <th className="px-1 py-1.5 text-center font-medium text-gray-500">
                        本
                      </th>
                      <th className="px-1 py-1.5 text-center font-medium text-gray-500">
                        点
                      </th>
                      <th className="px-1 py-1.5 text-center font-medium text-gray-500">
                        四
                      </th>
                      <th className="px-1 py-1.5 text-center font-medium text-gray-500">
                        三振
                      </th>
                      <th className="px-1 py-1.5 text-center font-medium text-gray-500">
                        盗
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {players.map((p) => {
                      const stats = battingStats[p.id];
                      if (!stats) return null;
                      return (
                        <tr key={p.id} className="border-b border-gray-50">
                          <td className="px-1 py-1.5 font-medium text-gray-900">
                            #{p.number}
                          </td>
                          <td className="px-1 py-1.5 text-center">
                            {stats.at_bats || "-"}
                          </td>
                          <td className="px-1 py-1.5 text-center">
                            {stats.hits || "-"}
                          </td>
                          <td className="px-1 py-1.5 text-center">
                            {stats.doubles || "-"}
                          </td>
                          <td className="px-1 py-1.5 text-center">
                            {stats.triples || "-"}
                          </td>
                          <td className="px-1 py-1.5 text-center">
                            {stats.home_runs || "-"}
                          </td>
                          <td className="px-1 py-1.5 text-center">
                            {stats.rbis || "-"}
                          </td>
                          <td className="px-1 py-1.5 text-center">
                            {stats.walks || "-"}
                          </td>
                          <td className="px-1 py-1.5 text-center">
                            {stats.strikeouts || "-"}
                          </td>
                          <td className="px-1 py-1.5 text-center">
                            {stats.stolen_bases || "-"}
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

        <Button className="w-full" onClick={handleSave} disabled={isSaving}>
          {isSaving ? "保存中..." : "成績を保存"}
        </Button>
      </div>
    </div>
  );
}
