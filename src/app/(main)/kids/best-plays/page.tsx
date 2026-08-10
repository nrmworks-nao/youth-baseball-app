"use client";

import { useState, useEffect, useCallback } from "react";
import Image from "next/image";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay, EmptyState } from "@/components/ui/error-display";
import { PlayerAvatar } from "@/components/features/PlayerAvatar";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { usePermission } from "@/hooks/usePermission";
import { getBestPlays, createBestPlay } from "@/lib/supabase/queries/kids";
import { getPlayers } from "@/lib/supabase/queries/players";
import { getGames } from "@/lib/supabase/queries/games";
import { supabase } from "@/lib/supabase/client";
import { getErrorMessage } from "@/lib/supabase/error-handler";
import type { BestPlay, Player, Game } from "@/types";

export default function BestPlaysPage() {
  const { currentTeam, currentMembership, isLoading: teamLoading } = useCurrentTeam();
  const { hasPermission } = usePermission(
    currentMembership?.permission_group ?? null,
    currentMembership?.is_admin ?? false
  );
  const [plays, setPlays] = useState<BestPlay[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // 手動追加フォーム
  const canAdd = hasPermission(["director", "coach"]);
  const [showForm, setShowForm] = useState(false);
  const [players, setPlayers] = useState<Player[]>([]);
  const [games, setGames] = useState<Game[]>([]);
  const [formPlayerId, setFormPlayerId] = useState("");
  const [formGameId, setFormGameId] = useState("");
  const [formTitle, setFormTitle] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!currentTeam) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getBestPlays(currentTeam.id);
      setPlays(data);
    } catch {
      setError("ベストプレーの取得に失敗しました");
    } finally {
      setLoading(false);
    }
  }, [currentTeam]);

  useEffect(() => {
    if (teamLoading || !currentTeam) return;
    loadData();
  }, [currentTeam, teamLoading, loadData]);

  // フォームを開いたときに選手・試合の候補を読み込む
  useEffect(() => {
    if (!showForm || !currentTeam || players.length > 0) return;
    const loadFormOptions = async () => {
      try {
        const [playerList, gameList] = await Promise.all([
          getPlayers(currentTeam.id),
          getGames(currentTeam.id),
        ]);
        setPlayers(playerList);
        const sorted = [...gameList].sort((a, b) =>
          b.game_date.localeCompare(a.game_date)
        );
        setGames(sorted.slice(0, 20));
      } catch {
        setSubmitError("選手・試合の取得に失敗しました");
      }
    };
    loadFormOptions();
  }, [showForm, currentTeam, players.length]);

  const handleSubmit = async () => {
    if (!currentTeam || !formPlayerId || !formTitle.trim()) return;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("ログインが必要です");

      const selectedGame = games.find((g) => g.id === formGameId);
      const playDate =
        selectedGame?.game_date ?? new Date().toISOString().slice(0, 10);

      await createBestPlay({
        team_id: currentTeam.id,
        game_id: formGameId || undefined,
        player_id: formPlayerId,
        title: formTitle.trim(),
        description: formDescription.trim() || undefined,
        is_auto: false,
        play_date: playDate,
        created_by: user.id,
      });

      setShowForm(false);
      setFormPlayerId("");
      setFormGameId("");
      setFormTitle("");
      setFormDescription("");
      await loadData();
    } catch (err) {
      setSubmitError(getErrorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  if (teamLoading || loading) return <Loading />;
  if (error) return <ErrorDisplay message={error} onRetry={loadData} />;

  // 日付でグループ化
  const grouped = plays.reduce<Record<string, BestPlay[]>>((acc, play) => {
    if (!acc[play.play_date]) acc[play.play_date] = [];
    acc[play.play_date].push(play);
    return acc;
  }, {});

  return (
    <div className="flex flex-col">
      {/* ヘッダー */}
      <div className="flex items-center justify-between border-b border-gray-200 bg-white px-4 py-3">
        <div>
          <h2 className="text-base font-bold text-gray-900">ベストプレー集</h2>
          {plays.length > 0 && (
            <p className="text-xs text-gray-500">{plays.length}個のベストプレー</p>
          )}
        </div>
        {canAdd && (
          <Button size="sm" onClick={() => setShowForm((prev) => !prev)}>
            {showForm ? "閉じる" : "+ 追加"}
          </Button>
        )}
      </div>

      {/* 手動追加フォーム */}
      {canAdd && showForm && (
        <div className="border-b border-gray-200 bg-white p-4">
          <div className="space-y-3">
            {submitError && (
              <div className="rounded-lg bg-red-50 p-3 text-xs text-red-600">
                {submitError}
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-500">
                選手 <span className="text-red-500">*</span>
              </label>
              <select
                className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm"
                value={formPlayerId}
                onChange={(e) => setFormPlayerId(e.target.value)}
              >
                <option value="">選手を選択</option>
                {players.map((p) => (
                  <option key={p.id} value={p.id}>
                    #{p.number} {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-500">
                試合（任意）
              </label>
              <select
                className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm"
                value={formGameId}
                onChange={(e) => setFormGameId(e.target.value)}
              >
                <option value="">試合を選択しない</option>
                {games.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.game_date} vs {g.opponent_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-500">
                タイトル <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm"
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder="例: ファインプレー"
                maxLength={50}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-500">
                プレー内容
              </label>
              <textarea
                className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm"
                rows={2}
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                placeholder="例: センターへの大きな当たりをジャンプキャッチ！"
                maxLength={200}
              />
            </div>
            <Button
              className="w-full"
              onClick={handleSubmit}
              disabled={isSubmitting || !formPlayerId || !formTitle.trim()}
            >
              {isSubmitting ? "登録中..." : "ベストプレーを登録"}
            </Button>
          </div>
        </div>
      )}

      {plays.length === 0 ? (
        <EmptyState
          title="まだベストプレーがありません"
          description="試合後に自動登録されるか、手動で追加できます"
        />
      ) : (
        <div className="space-y-4 p-4">
          {(Object.entries(grouped) as [string, BestPlay[]][]).map(([date, datePlays]) => (
            <div key={date}>
              <div className="mb-2 flex items-center gap-2">
                <span className="text-xs font-medium text-gray-500">
                  {new Date(date).toLocaleDateString("ja-JP", {
                    year: "numeric",
                    month: "long",
                    day: "numeric",
                  })}
                </span>
                {datePlays[0]?.game && (
                  <span className="inline-flex items-center rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-medium text-red-800">
                    vs {(datePlays[0].game as { opponent_name: string }).opponent_name}
                  </span>
                )}
              </div>

              <div className="space-y-2">
                {datePlays.map((play) => (
                  <Card
                    key={play.id}
                    className="border-l-4 border-l-orange-400 bg-gradient-to-r from-orange-50 to-white"
                  >
                    <CardContent className="p-3">
                      <div className="flex items-start gap-3">
                        {/* 写真枠 */}
                        <div className="flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-lg bg-orange-100 text-2xl">
                          {play.photo_url ? (
                            <Image
                              src={play.photo_url}
                              alt={play.title}
                              width={56}
                              height={56}
                              className="h-full w-full rounded-lg object-cover"
                            />
                          ) : (
                            "⚡"
                          )}
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-bold text-gray-900">
                              {play.title}
                            </span>
                            {play.is_auto && (
                              <span className="rounded-full bg-green-100 px-1.5 py-0.5 text-[10px] text-green-700">
                                自動
                              </span>
                            )}
                          </div>

                          <div className="mt-0.5 flex items-center gap-1.5">
                            {play.player && (
                              <PlayerAvatar player={play.player} size="sm" />
                            )}
                            <span className="text-xs font-medium text-orange-700">
                              {play.player?.name}
                            </span>
                            {play.player?.number !== undefined && (
                              <span className="text-[10px] text-gray-400">
                                #{play.player.number}
                              </span>
                            )}
                          </div>

                          {play.description && (
                            <p className="mt-1 text-xs text-gray-600 leading-relaxed">
                              {play.description}
                            </p>
                          )}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
