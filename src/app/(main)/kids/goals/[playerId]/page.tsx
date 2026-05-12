"use client";

import { useState, useEffect, useCallback } from "react";
import { useParams } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay, EmptyState } from "@/components/ui/error-display";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import {
  getPlayerGoals,
  createPlayerGoal,
  updatePlayerGoal,
  deletePlayerGoal,
  getMyChildPlayerIds,
} from "@/lib/supabase/queries/kids";
import { supabase } from "@/lib/supabase/client";
import type { PlayerGoal, GoalStatus } from "@/types";

const STATUS_CONFIG: Record<GoalStatus, { label: string; color: string }> = {
  active: { label: "チャレンジ中", color: "bg-blue-100 text-blue-800" },
  achieved: { label: "達成！", color: "bg-green-100 text-green-800" },
  expired: { label: "期限切れ", color: "bg-gray-100 text-gray-500" },
};

export default function GoalsPage() {
  const params = useParams();
  const playerId = params.playerId as string;
  const { currentTeam, currentMembership, isLoading: teamLoading } = useCurrentTeam();
  const [goals, setGoals] = useState<PlayerGoal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingGoal, setEditingGoal] = useState<PlayerGoal | null>(null);
  const [formTitle, setFormTitle] = useState("");
  const [formTarget, setFormTarget] = useState("");
  const [formCurrent, setFormCurrent] = useState("");
  const [formDeadline, setFormDeadline] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [isParent, setIsParent] = useState(false);

  const isAdmin = currentMembership?.is_admin ?? false;
  const canManageGoals = isAdmin || isParent;

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getPlayerGoals(playerId);
      setGoals(data);
    } catch {
      setError("目標データの取得に失敗しました");
    } finally {
      setLoading(false);
    }
  }, [playerId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // ログインユーザーがこの選手の保護者か判定
  useEffect(() => {
    if (!currentTeam) return;
    let cancelled = false;
    (async () => {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) return;
        const ids = await getMyChildPlayerIds(user.id, currentTeam.id);
        if (!cancelled) setIsParent(ids.includes(playerId));
      } catch {
        if (!cancelled) setIsParent(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [currentTeam, playerId]);

  const activeGoals = goals.filter((g) => g.status === "active");
  const achievedGoals = goals.filter((g) => g.status === "achieved");
  const expiredGoals = goals.filter((g) => g.status === "expired");

  const resetForm = () => {
    setFormTitle("");
    setFormTarget("");
    setFormCurrent("");
    setFormDeadline("");
    setEditingGoal(null);
    setShowForm(false);
  };

  const openCreateForm = () => {
    setEditingGoal(null);
    setFormTitle("");
    setFormTarget("");
    setFormCurrent("0");
    setFormDeadline("");
    setShowForm(true);
  };

  const openEditForm = (goal: PlayerGoal) => {
    setEditingGoal(goal);
    setFormTitle(goal.title);
    setFormTarget(String(goal.target_value));
    setFormCurrent(String(goal.current_value));
    setFormDeadline(goal.deadline ?? "");
    setShowForm(true);
  };

  const handleSubmit = async () => {
    if (!formTitle || !formTarget || !currentTeam) return;
    setSubmitting(true);
    try {
      if (editingGoal) {
        const updated = await updatePlayerGoal(editingGoal.id, {
          title: formTitle,
          target_value: parseInt(formTarget),
          current_value: parseInt(formCurrent || "0"),
          deadline: formDeadline || undefined,
        });
        setGoals((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
      } else {
        const goal = await createPlayerGoal({
          player_id: playerId,
          team_id: currentTeam.id,
          title: formTitle,
          target_value: parseInt(formTarget),
          deadline: formDeadline || undefined,
        });
        setGoals((prev) => [goal, ...prev]);
      }
      setError(null);
      resetForm();
    } catch {
      setError(editingGoal ? "目標の更新に失敗しました" : "目標の追加に失敗しました");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (goal: PlayerGoal) => {
    if (!window.confirm(`「${goal.title}」を削除しますか？\nこの操作は元に戻せません。`)) {
      return;
    }
    try {
      await deletePlayerGoal(goal.id);
      setGoals((prev) => prev.filter((g) => g.id !== goal.id));
      setError(null);
    } catch {
      setError("目標の削除に失敗しました");
    }
  };

  if (teamLoading || loading) return <Loading />;
  if (error && goals.length === 0)
    return <ErrorDisplay message={error} onRetry={loadData} />;

  return (
    <div className="flex flex-col">
      {/* ヘッダー */}
      <div className="flex items-center justify-between border-b border-gray-200 bg-white px-4 py-3">
        <div>
          <h2 className="text-base font-bold text-gray-900">マイ目標チャレンジ</h2>
          <p className="text-xs text-gray-500">
            アクティブ: {activeGoals.length}/3
          </p>
        </div>
        {!showForm && canManageGoals && activeGoals.length < 3 && (
          <Button size="sm" onClick={openCreateForm}>
            目標追加
          </Button>
        )}
        {showForm && (
          <Button size="sm" variant="secondary" onClick={resetForm}>
            キャンセル
          </Button>
        )}
      </div>

      {error && (
        <div className="mx-4 mt-2 rounded-lg bg-red-50 border border-red-200 p-2 text-center text-xs text-red-700">
          {error}
        </div>
      )}

      {/* 目標作成・編集フォーム */}
      {showForm && (
        <div className="border-b border-gray-200 bg-green-50 p-4 space-y-3">
          <p className="text-xs font-medium text-green-700">
            {editingGoal ? "目標を編集" : "新しい目標を追加"}
          </p>
          <input
            type="text"
            placeholder="目標タイトル（例: 打率を.300にする）"
            value={formTitle}
            onChange={(e) => setFormTitle(e.target.value)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-green-500 focus:outline-none"
          />
          <label className="flex flex-col gap-1 text-xs text-gray-600">
            目標値（数値）
            <input
              type="number"
              value={formTarget}
              onChange={(e) => setFormTarget(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-green-500 focus:outline-none"
            />
          </label>
          {editingGoal && (
            <label className="flex flex-col gap-1 text-xs text-gray-600">
              現在値（進捗）
              <input
                type="number"
                value={formCurrent}
                onChange={(e) => setFormCurrent(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-green-500 focus:outline-none"
              />
            </label>
          )}
          <label className="flex flex-col gap-1 text-xs text-gray-600">
            期限（任意）
            <input
              type="date"
              value={formDeadline}
              onChange={(e) => setFormDeadline(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-green-500 focus:outline-none"
            />
          </label>
          <Button
            onClick={handleSubmit}
            className="w-full"
            disabled={!formTitle || !formTarget || submitting}
          >
            {submitting
              ? editingGoal
                ? "更新中..."
                : "追加中..."
              : editingGoal
              ? "目標を更新"
              : "目標を追加"}
          </Button>
        </div>
      )}

      <div className="space-y-4 p-4">
        {goals.length === 0 ? (
          <EmptyState
            title="まだ目標が設定されていません"
            description={
              canManageGoals
                ? "「目標追加」ボタンから新しい目標を設定しよう"
                : "保護者が目標を設定するとここに表示されます"
            }
          />
        ) : (
          <>
            {/* アクティブ目標 */}
            {activeGoals.length > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-bold text-gray-900">
                  チャレンジ中の目標
                </h3>
                <div className="space-y-3">
                  {activeGoals.map((goal) => {
                    const progress = goal.target_value > 0
                      ? Math.min((goal.current_value / goal.target_value) * 100, 100)
                      : 0;
                    return (
                      <Card key={goal.id} className="border-2 border-blue-200 bg-gradient-to-r from-blue-50 to-indigo-50">
                        <CardContent className="p-4">
                          <div className="flex items-start justify-between mb-2">
                            <div className="flex items-center gap-2">
                              <span className="text-lg">🎯</span>
                              <span className="text-sm font-bold text-gray-900">
                                {goal.title}
                              </span>
                            </div>
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${STATUS_CONFIG.active.color}`}>
                              {STATUS_CONFIG.active.label}
                            </span>
                          </div>

                          {/* プログレスバー */}
                          <div className="relative h-5 overflow-hidden rounded-full bg-gray-200 mb-1.5">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-blue-400 to-indigo-500 transition-all duration-500"
                              style={{ width: `${progress}%` }}
                            />
                            <div className="absolute inset-0 flex items-center justify-center">
                              <span className="text-[10px] font-bold text-white drop-shadow-sm">
                                {Math.round(progress)}%
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center justify-between text-xs text-gray-500">
                            <span>
                              現在値: {goal.current_value} / 目標: {goal.target_value}
                            </span>
                            {goal.deadline && (
                              <span>
                                期限: {new Date(goal.deadline).toLocaleDateString("ja-JP")}
                              </span>
                            )}
                          </div>

                          {canManageGoals && (
                            <div className="mt-3 flex justify-end gap-2">
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => openEditForm(goal)}
                              >
                                編集
                              </Button>
                              <Button
                                size="sm"
                                variant="destructive"
                                onClick={() => handleDelete(goal)}
                              >
                                削除
                              </Button>
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 達成済み */}
            {achievedGoals.length > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-bold text-gray-900">達成済み</h3>
                <div className="space-y-2">
                  {achievedGoals.map((goal) => (
                    <Card key={goal.id} className="border-2 border-green-200 bg-green-50">
                      <CardContent className="p-3">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="text-lg">🏆</span>
                            <span className="text-sm font-medium text-gray-900">
                              {goal.title}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${STATUS_CONFIG.achieved.color}`}>
                              達成！
                            </span>
                            {canManageGoals && (
                              <Button
                                size="sm"
                                variant="destructive"
                                onClick={() => handleDelete(goal)}
                              >
                                削除
                              </Button>
                            )}
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              </div>
            )}

            {/* 期限切れ */}
            {expiredGoals.length > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-bold text-gray-500">アーカイブ</h3>
                <div className="space-y-2">
                  {expiredGoals.map((goal) => (
                    <Card key={goal.id} className="opacity-60">
                      <CardContent className="p-3">
                        <div className="flex items-center justify-between">
                          <span className="text-sm text-gray-500">{goal.title}</span>
                          <div className="flex items-center gap-2">
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${STATUS_CONFIG.expired.color}`}>
                              期限切れ
                            </span>
                            {canManageGoals && (
                              <Button
                                size="sm"
                                variant="destructive"
                                onClick={() => handleDelete(goal)}
                              >
                                削除
                              </Button>
                            )}
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
