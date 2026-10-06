"use client";

import { useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { usePermission } from "@/hooks/usePermission";
import { useLineupEditor } from "@/hooks/useLineupEditor";
import type { LineupEntry } from "@/hooks/useLineupEditor";
import { getPlayers } from "@/lib/supabase/queries/players";
import {
  getGame,
  getGameLineups,
  updateGame,
  deleteGameLineups,
  upsertGameLineup,
} from "@/lib/supabase/queries/games";
import { POSITIONS, formatPositionLabel } from "@/lib/constants/baseball";
import { formatTimeHm } from "@/lib/utils/datetime";
import type { Player, GameType, InningScore } from "@/types";

interface InningScoreEntry {
  inning: number;
  score_team: string;
  score_opponent: string;
}

export default function GameEditPage() {
  const params = useParams();
  const gameId = params.gameId as string;
  const router = useRouter();
  const { currentTeam, currentMembership, isLoading: teamLoading } = useCurrentTeam();
  const { hasPermission } = usePermission(
    currentMembership?.permission_group ?? null,
    currentMembership?.is_admin ?? false
  );
  const canEditGame = hasPermission(["director", "coach"]);

  const [players, setPlayers] = useState<Player[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 読み込み時点で大会名が入っていたか（大会以外へ変更したときに null でクリアするため）
  const [hadTournamentName, setHadTournamentName] = useState(false);
  const [formData, setFormData] = useState({
    opponent_name: "",
    game_date: "",
    start_time: "",
    venue: "",
    game_type: "practice" as GameType,
    tournament_name: "",
    result: "",
    score_team: "",
    score_opponent: "",
    notes: "",
    total_innings: 7,
    is_home: false,
  });
  const [innings, setInnings] = useState(7);
  const [inningScores, setInningScores] = useState<InningScoreEntry[]>(
    Array.from({ length: 7 }, (_, i) => ({
      inning: i + 1,
      score_team: "",
      score_opponent: "",
    }))
  );

  const {
    lineup,
    setLineup,
    substitutes,
    setSubstitutes,
    updateLineup,
    updateSubstitute,
    getAvailablePlayers,
    getAvailableSubstitutePlayers,
    getDuplicatePositionWarning,
    handleAddSubstitute,
    handleRemoveSubstitute,
  } = useLineupEditor(players);

  // 試合データと選手データを読み込み
  useEffect(() => {
    if (teamLoading || !currentTeam) return;
    const load = async () => {
      try {
        const [gameData, lineupData, playersData] = await Promise.all([
          getGame(gameId),
          getGameLineups(gameId),
          getPlayers(currentTeam.id),
        ]);
        setPlayers(playersData);

        // フォームに既存データをセット
        setFormData({
          opponent_name: gameData.opponent_name,
          game_date: gameData.game_date,
          start_time: formatTimeHm(gameData.start_time),
          venue: gameData.venue ?? "",
          game_type: gameData.game_type,
          tournament_name: gameData.tournament_name ?? "",
          result: gameData.result ?? "",
          score_team: gameData.score_team != null ? String(gameData.score_team) : "",
          score_opponent: gameData.score_opponent != null ? String(gameData.score_opponent) : "",
          notes: gameData.notes ?? "",
          total_innings: gameData.total_innings ?? 7,
          is_home: gameData.is_home ?? false,
        });
        setHadTournamentName(!!gameData.tournament_name);

        // イニングスコアの初期値をセット
        // （イニング別得点があればその数、なければ規定イニング数からイニング数を復元する）
        if (gameData.inning_scores && gameData.inning_scores.length > 0) {
          const inningCount = gameData.inning_scores.length;
          setInnings(inningCount);
          setInningScores(
            gameData.inning_scores.map((is: InningScore) => ({
              inning: is.inning,
              score_team: String(is.score_team),
              score_opponent: String(is.score_opponent),
            }))
          );
        } else if (gameData.total_innings) {
          setInnings(gameData.total_innings);
          setInningScores(
            Array.from({ length: gameData.total_innings }, (_, i) => ({
              inning: i + 1,
              score_team: "",
              score_opponent: "",
            }))
          );
        }

        // ラインナップの初期値をセット
        const starters = lineupData
          .filter((l) => l.is_starter)
          .sort((a, b) => (a.batting_order ?? 99) - (b.batting_order ?? 99));

        const newLineup: LineupEntry[] = Array.from({ length: 9 }, (_, i) => {
          const existing = starters[i];
          return {
            batting_order: i + 1,
            player_id: existing?.player_id ?? "",
            position: existing?.position ?? "",
            is_starter: true,
            game_number: existing?.game_number ?? undefined,
          };
        });
        setLineup(newLineup);

        // 控え選手のセット
        const subs = lineupData.filter((l) => !l.is_starter);
        setSubstitutes(
          subs.map((s) => ({
            batting_order: 0,
            player_id: s.player_id,
            position: s.position ?? "",
            is_starter: false,
            game_number: s.game_number ?? undefined,
          }))
        );
      } catch {
        setError("試合データの取得に失敗しました");
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [currentTeam, teamLoading, gameId, setLineup, setSubstitutes]);

  // スコアから結果を自動判定
  useEffect(() => {
    const st = parseInt(formData.score_team);
    const so = parseInt(formData.score_opponent);
    if (!isNaN(st) && !isNaN(so)) {
      if (st > so) setFormData((prev) => ({ ...prev, result: "win" }));
      else if (st < so) setFormData((prev) => ({ ...prev, result: "lose" }));
      else setFormData((prev) => ({ ...prev, result: "draw" }));
    }
  }, [formData.score_team, formData.score_opponent]);

  const handleInningsChange = (count: number) => {
    setInnings(count);
    // 保存時は formData.total_innings を送るため、表示用の innings と同期する
    setFormData((prev) => ({ ...prev, total_innings: count }));
    setInningScores(
      Array.from({ length: count }, (_, i) => ({
        inning: i + 1,
        score_team: inningScores[i]?.score_team ?? "",
        score_opponent: inningScores[i]?.score_opponent ?? "",
      }))
    );
  };

  const updateInningScore = (
    index: number,
    field: "score_team" | "score_opponent",
    value: string
  ) => {
    const updated = inningScores.map((is, i) =>
      i === index ? { ...is, [field]: value } : is
    );
    setInningScores(updated);

    // イニングスコアの合計を自動計算
    const totalTeam = updated.reduce(
      (sum, is) => sum + (is.score_team !== "" ? parseInt(is.score_team) || 0 : 0),
      0
    );
    const totalOpponent = updated.reduce(
      (sum, is) => sum + (is.score_opponent !== "" ? parseInt(is.score_opponent) || 0 : 0),
      0
    );
    setFormData((prev) => ({
      ...prev,
      score_team: String(totalTeam),
      score_opponent: String(totalOpponent),
    }));
  };

  const handleSubmit = async () => {
    if (!currentTeam) return;
    if (!formData.opponent_name || !formData.game_date) {
      setError("対戦チーム名と試合日は必須です");
      return;
    }

    setIsSaving(true);
    setError(null);
    try {
      // イニングスコアを整形（入力があるもののみ）
      const hasInningScores = inningScores.some(
        (is) => is.score_team !== "" || is.score_opponent !== ""
      );
      const parsedInningScores: InningScore[] | undefined = hasInningScores
        ? inningScores.map((is) => ({
            inning: is.inning,
            score_team: is.score_team !== "" ? parseInt(is.score_team) || 0 : 0,
            score_opponent:
              is.score_opponent !== "" ? parseInt(is.score_opponent) || 0 : 0,
          }))
        : undefined;

      await updateGame(gameId, {
        opponent_name: formData.opponent_name,
        game_date: formData.game_date,
        // 未入力なら null で保存し、既存の開始時間をクリアできるようにする
        start_time: formData.start_time || null,
        venue: formData.venue || undefined,
        game_type: formData.game_type,
        // 大会名: 大会なら入力値（空欄は null でクリア）、大会以外は元々入っていた場合のみ null でクリアする
        // （列未適用の環境でも、大会名を使っていない試合の編集が失敗しないよう、必要なときだけ送る）
        ...(formData.game_type === "tournament"
          ? { tournament_name: formData.tournament_name.trim() || null }
          : hadTournamentName
            ? { tournament_name: null }
            : {}),
        result: formData.result || undefined,
        score_team: parseInt(formData.score_team) || 0,
        score_opponent: parseInt(formData.score_opponent) || 0,
        inning_scores: parsedInningScores,
        notes: formData.notes || undefined,
        total_innings: formData.total_innings,
        is_home: formData.is_home,
      });

      // ラインナップ更新: 既存を削除して再登録
      await deleteGameLineups(gameId);

      // 先発選手を登録
      const lineupEntries = lineup.filter((l) => l.player_id);
      for (const entry of lineupEntries) {
        await upsertGameLineup({
          game_id: gameId,
          team_id: currentTeam.id,
          player_id: entry.player_id,
          batting_order: entry.batting_order,
          position: entry.position || undefined,
          is_starter: true,
          game_number: entry.game_number,
        });
      }

      // 控え選手を登録
      const substituteEntries = substitutes.filter((s) => s.player_id);
      for (const entry of substituteEntries) {
        await upsertGameLineup({
          game_id: gameId,
          team_id: currentTeam.id,
          player_id: entry.player_id,
          batting_order: undefined,
          position: entry.position || undefined,
          is_starter: false,
          game_number: entry.game_number,
        });
      }

      router.push(`/games/${gameId}`);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "不明なエラー";
      setError(`試合の更新に失敗しました: ${message}`);
    } finally {
      setIsSaving(false);
    }
  };

  const positionWarning = getDuplicatePositionWarning();

  if (teamLoading || isLoading) return <Loading className="min-h-screen" />;
  if (!canEditGame) return <ErrorDisplay message="試合編集の権限がありません" />;

  return (
    <div className="flex flex-col">
      {/* ヘッダー */}
      <div className="flex items-center gap-2 border-b border-gray-200 bg-white px-4 py-3">
        <Link href={`/games/${gameId}`} className="flex min-h-[44px] min-w-[44px] items-center justify-center p-2">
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
        <h2 className="text-base font-bold text-gray-900">試合結果編集</h2>
      </div>

      <div className="space-y-4 p-4">
        {error && (
          <div className="rounded-lg bg-red-50 p-3 text-xs text-red-600">
            {error}
          </div>
        )}

        {/* 基本情報 */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">基本情報</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Select
              label="試合種別"
              value={formData.game_type}
              onChange={(e) =>
                setFormData({
                  ...formData,
                  game_type: e.target.value as GameType,
                })
              }
              options={[
                { value: "practice", label: "練習試合" },
                { value: "tournament", label: "大会" },
                { value: "league", label: "リーグ戦" },
              ]}
            />
            {formData.game_type === "tournament" && (
              <Input
                id="game-tournament-name"
                label="大会名"
                placeholder="例: ノーブルホームカップ"
                value={formData.tournament_name}
                onChange={(e) =>
                  setFormData({ ...formData, tournament_name: e.target.value })
                }
              />
            )}
            <Input
              label="対戦チーム名"
              placeholder="例: 東京ジュニアーズ"
              value={formData.opponent_name}
              onChange={(e) =>
                setFormData({ ...formData, opponent_name: e.target.value })
              }
            />
            <Input
              label="試合日"
              type="date"
              value={formData.game_date}
              onChange={(e) =>
                setFormData({ ...formData, game_date: e.target.value })
              }
            />
            <Input
              id="game-start-time"
              label="試合開始時間"
              type="time"
              value={formData.start_time}
              onChange={(e) =>
                setFormData({ ...formData, start_time: e.target.value })
              }
            />
            <Input
              label="会場"
              placeholder="例: 中央公園グラウンド"
              value={formData.venue}
              onChange={(e) =>
                setFormData({ ...formData, venue: e.target.value })
              }
            />
            {/* 先攻・後攻 */}
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-700">先攻・後攻</label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setFormData({ ...formData, is_home: false })}
                  className={`min-h-[44px] flex-1 rounded-md border px-3 py-2 text-xs font-medium ${
                    !formData.is_home
                      ? "border-green-500 bg-green-50 text-green-700"
                      : "border-gray-200 text-gray-600"
                  }`}
                >
                  先攻（表から攻撃）
                </button>
                <button
                  type="button"
                  onClick={() => setFormData({ ...formData, is_home: true })}
                  className={`min-h-[44px] flex-1 rounded-md border px-3 py-2 text-xs font-medium ${
                    formData.is_home
                      ? "border-green-500 bg-green-50 text-green-700"
                      : "border-gray-200 text-gray-600"
                  }`}
                >
                  後攻（裏から攻撃）
                </button>
              </div>
            </div>
            <Select
              label="試合結果"
              value={formData.result}
              onChange={(e) =>
                setFormData({ ...formData, result: e.target.value })
              }
              options={[
                { value: "", label: "選択してください" },
                { value: "win", label: "勝ち" },
                { value: "lose", label: "負け" },
                { value: "draw", label: "引分" },
              ]}
            />
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-700">
                  自チーム得点
                </label>
                <p className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm font-bold text-gray-900">
                  {formData.score_team || "0"}
                </p>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-700">
                  相手チーム得点
                </label>
                <p className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm font-bold text-gray-900">
                  {formData.score_opponent || "0"}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* イニングスコア */}
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="text-sm">イニングスコア</CardTitle>
              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-500">回数:</span>
                {[5, 6, 7].map((n) => (
                  <button
                    key={n}
                    onClick={() => handleInningsChange(n)}
                    className={`min-h-[44px] rounded px-3 py-1 text-xs font-medium ${
                      innings === n
                        ? "bg-green-600 text-white"
                        : "bg-gray-100 text-gray-600"
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
          </CardHeader>
          <CardContent className="px-2 pb-4">
            <div className="overflow-x-auto">
              <table className="w-full text-center text-xs">
                <thead>
                  <tr className="border-b border-gray-200">
                    <th className="px-2 py-1.5 text-left font-medium text-gray-500">
                      &nbsp;
                    </th>
                    {inningScores.map((is) => (
                      <th
                        key={is.inning}
                        className="px-1 py-1.5 font-medium text-gray-500"
                      >
                        {is.inning}
                      </th>
                    ))}
                    <th className="px-1 py-1.5 font-medium text-gray-500">計</th>
                  </tr>
                </thead>
                <tbody>
                  {/* 先攻（上段） */}
                  <tr className="border-b border-gray-100">
                    <td className="px-2 py-1 text-left text-xs font-medium text-gray-700">
                      {formData.is_home ? "相手" : "自チーム"}
                    </td>
                    {inningScores.map((is, i) => (
                      <td key={is.inning} className="px-0.5 py-2">
                        <input
                          type="number"
                          min="0"
                          max="99"
                          className="w-12 min-h-[44px] rounded border border-gray-200 px-1 py-2 text-center text-sm"
                          value={formData.is_home ? is.score_opponent : is.score_team}
                          onChange={(e) =>
                            updateInningScore(
                              i,
                              formData.is_home ? "score_opponent" : "score_team",
                              e.target.value
                            )
                          }
                        />
                      </td>
                    ))}
                    <td className="px-1 py-2 text-center text-sm font-bold text-gray-900">
                      {formData.is_home
                        ? formData.score_opponent || "0"
                        : formData.score_team || "0"}
                    </td>
                  </tr>
                  {/* 後攻（下段） */}
                  <tr>
                    <td className="px-2 py-1 text-left text-xs font-medium text-gray-700">
                      {formData.is_home ? "自チーム" : "相手"}
                    </td>
                    {inningScores.map((is, i) => (
                      <td key={is.inning} className="px-0.5 py-2">
                        <input
                          type="number"
                          min="0"
                          max="99"
                          className="w-12 min-h-[44px] rounded border border-gray-200 px-1 py-2 text-center text-sm"
                          value={formData.is_home ? is.score_team : is.score_opponent}
                          onChange={(e) =>
                            updateInningScore(
                              i,
                              formData.is_home ? "score_team" : "score_opponent",
                              e.target.value
                            )
                          }
                        />
                      </td>
                    ))}
                    <td className="px-1 py-1 text-center text-sm font-bold text-gray-900">
                      {formData.is_home
                        ? formData.score_team || "0"
                        : formData.score_opponent || "0"}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        {/* スタメン・打順 */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">スタメン登録</CardTitle>
          </CardHeader>
          <CardContent className="px-2 pb-4">
            {positionWarning && (
              <div className="mb-2 rounded-md bg-yellow-50 px-3 py-2 text-xs text-yellow-700">
                {positionWarning}
              </div>
            )}
            <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-gray-200">
                  <th className="w-8 px-1 py-1.5 text-center font-medium text-gray-500">
                    打順
                  </th>
                  <th className="px-1 py-1.5 text-left font-medium text-gray-500">
                    選手
                  </th>
                  <th className="w-24 px-1 py-1.5 text-left font-medium text-gray-500">
                    守備位置
                  </th>
                  <th className="w-16 px-1 py-1.5 text-center font-medium text-gray-500">
                    背番号
                  </th>
                </tr>
              </thead>
              <tbody>
                {lineup.map((entry, i) => {
                  const available = getAvailablePlayers(i);
                  return (
                    <tr key={i} className="border-b border-gray-50">
                      <td className="px-1 py-1.5 text-center font-bold text-gray-700">
                        {entry.batting_order}
                      </td>
                      <td className="px-1 py-1.5">
                        <select
                          className="w-full min-h-[44px] rounded border border-gray-200 px-2 py-1 text-xs"
                          value={entry.player_id}
                          onChange={(e) =>
                            updateLineup(i, "player_id", e.target.value)
                          }
                        >
                          <option value="">選手を選択</option>
                          {available.map((p) => (
                            <option
                              key={p.id}
                              value={p.id}
                              disabled={p.disabled}
                            >
                              #{p.number} {p.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-1 py-1.5">
                        <select
                          className="w-full min-h-[44px] rounded border border-gray-200 px-2 py-1 text-xs"
                          value={entry.position}
                          onChange={(e) =>
                            updateLineup(i, "position", e.target.value)
                          }
                        >
                          <option value="">守備</option>
                          {POSITIONS.map((pos) => (
                            <option key={pos.value} value={pos.value}>
                              {formatPositionLabel(pos.value)}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-1 py-1.5">
                        {/* この試合の背番号（選手選択時に登録背番号を自動入力。大会用に上書き可能） */}
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={999}
                          aria-label={`${entry.batting_order}番の背番号`}
                          placeholder="-"
                          className="w-14 min-h-[44px] rounded border border-gray-200 px-1 py-1 text-center text-xs"
                          value={entry.game_number ?? ""}
                          onChange={(e) =>
                            updateLineup(
                              i,
                              "game_number",
                              e.target.value === "" ? undefined : Number(e.target.value)
                            )
                          }
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>

            {/* 控え選手 */}
            <div className="mt-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-medium text-gray-600">控え選手</span>
                <button
                  onClick={handleAddSubstitute}
                  className="min-h-[44px] rounded-md border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
                >
                  + 控え選手を追加
                </button>
              </div>
              {substitutes.length === 0 && (
                <p className="text-xs text-gray-400">控え選手はいません</p>
              )}
              {substitutes.map((sub, i) => {
                const available = getAvailableSubstitutePlayers(i);
                return (
                  <div
                    key={i}
                    className="mb-2 flex items-center gap-2"
                  >
                    <select
                      className="flex-1 min-h-[44px] rounded border border-gray-200 px-2 py-1 text-xs"
                      value={sub.player_id}
                      onChange={(e) =>
                        updateSubstitute(i, "player_id", e.target.value)
                      }
                    >
                      <option value="">選手を選択</option>
                      {available.map((p) => (
                        <option
                          key={p.id}
                          value={p.id}
                          disabled={p.disabled}
                        >
                          #{p.number} {p.name}
                        </option>
                      ))}
                    </select>
                    <select
                      className="w-28 min-h-[44px] rounded border border-gray-200 px-2 py-1 text-xs"
                      value={sub.position}
                      onChange={(e) =>
                        updateSubstitute(i, "position", e.target.value)
                      }
                    >
                      <option value="">守備</option>
                      {POSITIONS.map((pos) => (
                        <option key={pos.value} value={pos.value}>
                          {formatPositionLabel(pos.value)}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={999}
                      aria-label="控え選手の背番号"
                      placeholder="-"
                      className="w-14 min-h-[44px] rounded border border-gray-200 px-1 py-1 text-center text-xs"
                      value={sub.game_number ?? ""}
                      onChange={(e) =>
                        updateSubstitute(
                          i,
                          "game_number",
                          e.target.value === "" ? undefined : Number(e.target.value)
                        )
                      }
                    />
                    <button
                      onClick={() => handleRemoveSubstitute(i)}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-md bg-red-50 text-red-600 hover:bg-red-100"
                      aria-label="削除"
                    >
                      <svg
                        className="h-4 w-4"
                        fill="none"
                        viewBox="0 0 24 24"
                        strokeWidth={2}
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M6 18 18 6M6 6l12 12"
                        />
                      </svg>
                    </button>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

        {/* メモ */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">メモ</CardTitle>
          </CardHeader>
          <CardContent>
            <Textarea
              placeholder="試合のメモ（例: 春季大会2回戦、好投が光った）"
              value={formData.notes}
              onChange={(e) =>
                setFormData({ ...formData, notes: e.target.value })
              }
              rows={3}
            />
          </CardContent>
        </Card>

        {/* ボタン */}
        <div className="flex gap-3">
          <Button
            variant="outline"
            className="flex-1"
            onClick={() => router.push(`/games/${gameId}`)}
          >
            キャンセル
          </Button>
          <Button
            className="flex-1"
            onClick={handleSubmit}
            disabled={isSaving}
          >
            {isSaving ? "保存中..." : "変更を保存"}
          </Button>
        </div>
      </div>
    </div>
  );
}
