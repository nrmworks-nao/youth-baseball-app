"use client";

import { useState, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay, EmptyState } from "@/components/ui/error-display";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { usePermission } from "@/hooks/usePermission";
import { TeamChallengeBar } from "@/components/features/kids/TeamChallengeBar";
import {
  getTeamChallenges,
  createTeamChallenge,
  updateTeamChallenge,
  deleteTeamChallenge,
} from "@/lib/supabase/queries/kids";
import { supabase } from "@/lib/supabase/client";
import { formatJstDateInput } from "@/lib/utils/datetime";
import type { TeamChallenge } from "@/types";

export default function TeamChallengePage() {
  const { currentTeam, currentMembership, isLoading: teamLoading } = useCurrentTeam();
  const { canCreateTeamChallenge, canManageTeamChallenge } = usePermission(
    currentMembership?.permission_group ?? null,
    currentMembership?.is_admin ?? false
  );
  const [challenges, setChallenges] = useState<TeamChallenge[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingChallenge, setEditingChallenge] = useState<TeamChallenge | null>(null);
  const [formTitle, setFormTitle] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formTarget, setFormTarget] = useState("");
  const [formCurrent, setFormCurrent] = useState("");
  const [formEndDate, setFormEndDate] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    if (!currentTeam) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getTeamChallenges(currentTeam.id);
      setChallenges(data);
    } catch {
      setError("チャレンジデータの取得に失敗しました");
    } finally {
      setLoading(false);
    }
  }, [currentTeam]);

  useEffect(() => {
    if (teamLoading || !currentTeam) return;
    loadData();
  }, [currentTeam, teamLoading, loadData]);

  const activeChallenges = challenges.filter(
    (c) => c.current_value < c.target_value
  );
  const completedChallenges = challenges.filter(
    (c) => c.current_value >= c.target_value
  );

  const canCreate = canCreateTeamChallenge();
  const canManage = canManageTeamChallenge();

  const resetForm = () => {
    setFormTitle("");
    setFormDescription("");
    setFormTarget("");
    setFormCurrent("");
    setFormEndDate("");
    setEditingChallenge(null);
    setShowForm(false);
  };

  const openCreateForm = () => {
    setEditingChallenge(null);
    setFormTitle("");
    setFormDescription("");
    setFormTarget("");
    setFormCurrent("0");
    setFormEndDate("");
    setShowForm(true);
  };

  const openEditForm = (challenge: TeamChallenge) => {
    setEditingChallenge(challenge);
    setFormTitle(challenge.title);
    setFormDescription(challenge.description ?? "");
    setFormTarget(String(challenge.target_value));
    setFormCurrent(String(challenge.current_value));
    setFormEndDate(challenge.end_date);
    setShowForm(true);
  };

  const handleSubmit = async () => {
    if (!formTitle || !formTarget || !formEndDate || !currentTeam) return;
    setSubmitting(true);
    try {
      if (editingChallenge) {
        const updated = await updateTeamChallenge(editingChallenge.id, {
          title: formTitle,
          description: formDescription || undefined,
          target_value: parseInt(formTarget),
          current_value: parseInt(formCurrent || "0"),
          end_date: formEndDate,
        });
        setChallenges((prev) =>
          prev.map((c) => (c.id === updated.id ? updated : c))
        );
      } else {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) {
          setError("ログインが必要です");
          return;
        }
        const challenge = await createTeamChallenge({
          team_id: currentTeam.id,
          title: formTitle,
          description: formDescription || undefined,
          target_value: parseInt(formTarget),
          start_date: formatJstDateInput(new Date()),
          end_date: formEndDate,
          created_by: user.id,
        });
        setChallenges((prev) => [challenge, ...prev]);
      }
      setError(null);
      resetForm();
    } catch {
      setError(
        editingChallenge
          ? "チャレンジの更新に失敗しました"
          : "チャレンジの作成に失敗しました"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (challenge: TeamChallenge) => {
    if (!window.confirm(`「${challenge.title}」を削除しますか？\nこの操作は元に戻せません。`)) {
      return;
    }
    try {
      await deleteTeamChallenge(challenge.id);
      setChallenges((prev) => prev.filter((c) => c.id !== challenge.id));
      setError(null);
    } catch {
      setError("チャレンジの削除に失敗しました");
    }
  };

  const renderChallengeRow = (challenge: TeamChallenge) => (
    <div key={challenge.id} className="space-y-1.5">
      <TeamChallengeBar challenge={challenge} />
      {canManage && (
        <div className="flex justify-end gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => openEditForm(challenge)}
          >
            編集
          </Button>
          <Button
            size="sm"
            variant="destructive"
            onClick={() => handleDelete(challenge)}
          >
            削除
          </Button>
        </div>
      )}
    </div>
  );

  if (teamLoading || loading) return <Loading />;
  if (error && challenges.length === 0)
    return <ErrorDisplay message={error} onRetry={loadData} />;

  return (
    <div className="flex flex-col">
      {/* ヘッダー */}
      <div className="flex items-center justify-between border-b border-gray-200 bg-white px-4 py-3">
        <div>
          <h2 className="text-base font-bold text-gray-900">チームチャレンジ</h2>
          <p className="text-xs text-gray-500">
            みんなで達成しよう！（最大2つ）
          </p>
        </div>
        {!showForm && canCreate && activeChallenges.length < 2 && (
          <Button size="sm" onClick={openCreateForm}>
            作成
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

      {/* 作成・編集フォーム */}
      {showForm && (
        <div className="border-b border-gray-200 bg-blue-50 p-4 space-y-3">
          <p className="text-xs font-medium text-blue-700">
            {editingChallenge ? "チャレンジを編集" : "新しいチャレンジを作成"}
          </p>
          <input
            type="text"
            placeholder="チャレンジタイトル"
            value={formTitle}
            onChange={(e) => setFormTitle(e.target.value)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
          />
          <textarea
            placeholder="説明（任意）"
            value={formDescription}
            onChange={(e) => setFormDescription(e.target.value)}
            rows={2}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
          />
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-xs text-gray-600">
              目標値
              <input
                type="number"
                value={formTarget}
                onChange={(e) => setFormTarget(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-gray-600">
              終了日
              <input
                type="date"
                value={formEndDate}
                onChange={(e) => setFormEndDate(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
            </label>
          </div>
          {editingChallenge && (
            <label className="flex flex-col gap-1 text-xs text-gray-600">
              現在値（進捗）
              <input
                type="number"
                value={formCurrent}
                onChange={(e) => setFormCurrent(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
            </label>
          )}
          <Button
            onClick={handleSubmit}
            className="w-full"
            disabled={!formTitle || !formTarget || !formEndDate || submitting}
          >
            {submitting
              ? editingChallenge
                ? "更新中..."
                : "作成中..."
              : editingChallenge
              ? "チャレンジを更新"
              : "チャレンジを作成"}
          </Button>
        </div>
      )}

      <div className="space-y-4 p-4">
        {/* アクティブチャレンジ */}
        {activeChallenges.length > 0 && (
          <div>
            <h3 className="mb-2 text-sm font-bold text-gray-900">
              チャレンジ中
            </h3>
            <div className="space-y-3">
              {activeChallenges.map((challenge) => renderChallengeRow(challenge))}
            </div>
          </div>
        )}

        {activeChallenges.length === 0 && completedChallenges.length === 0 && (
          <EmptyState
            title="まだチャレンジがありません"
            description="新しいチャレンジを作成してチームで挑戦しよう！"
          />
        )}

        {activeChallenges.length === 0 && completedChallenges.length > 0 && (
          <div className="rounded-xl bg-gray-50 p-8 text-center">
            <span className="text-3xl">🎯</span>
            <p className="mt-2 text-sm text-gray-500">
              現在チャレンジはありません
            </p>
            <p className="text-xs text-gray-400">
              新しいチャレンジを作成しよう！
            </p>
          </div>
        )}

        {/* 達成済み */}
        {completedChallenges.length > 0 && (
          <div>
            <h3 className="mb-2 text-sm font-bold text-gray-900">
              達成済みチャレンジ
            </h3>
            <div className="space-y-3">
              {completedChallenges.map((challenge) => renderChallengeRow(challenge))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
