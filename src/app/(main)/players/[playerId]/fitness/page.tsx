"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import {
  FitnessRecordForm,
  type FitnessRecordFormValues,
} from "@/components/features/measurements/fitness-record-form";
import { FitnessLatestGrid } from "@/components/features/measurements/fitness-latest-grid";
import { FitnessTrendCharts } from "@/components/features/measurements/fitness-trend-charts";
import { FitnessHistoryTable } from "@/components/features/measurements/fitness-history-table";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { usePermission } from "@/hooks/usePermission";
import { supabase } from "@/lib/supabase/client";
import {
  getPlayerFitnessRecords,
  getPlayerTeamId,
  createPlayerFitnessRecord,
  updatePlayerFitnessRecord,
  deletePlayerFitnessRecord,
} from "@/lib/supabase/queries/players";
import {
  compareRecordsChronologically,
  getFitnessLatestValues,
} from "@/lib/utils/fitness-records";
import { toMeasurementErrorMessage } from "@/lib/utils/measurement-errors";
import type { PlayerFitnessRecord } from "@/types";

const LOGIN_REQUIRED_MESSAGE = "ログインが必要です";

/** フォームの状態（閉じている / 新規記録 / 修正） */
type FormState =
  | { mode: "closed" }
  | { mode: "create" }
  | { mode: "edit"; record: PlayerFitnessRecord };

export default function FitnessPage() {
  const params = useParams();
  const playerId = params.playerId as string;
  const { currentTeam, currentMembership, isLoading: teamLoading } = useCurrentTeam();
  const { canInputMeasurements } = usePermission(
    currentMembership?.permission_group ?? null,
    currentMembership?.is_admin ?? false
  );
  const [records, setRecords] = useState<PlayerFitnessRecord[]>([]);
  const [playerTeamId, setPlayerTeamId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>({ mode: "closed" });
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  // 保存・削除は成功したが、そのあとの再読み込みに失敗したときのメッセージ
  const [reloadError, setReloadError] = useState<string | null>(null);

  // 記録・修正・削除できるのは、在籍中の監督・コーチ・チーム管理者（is_admin）で、
  // この選手が現在のチームの選手である場合だけ（RLS の player_fitness_records_* と同じ範囲。
  // 保護者は不可）。useCurrentTeam は在籍中（is_active）のメンバーシップだけを返す。
  const canEdit =
    canInputMeasurements() && currentTeam != null && playerTeamId === currentTeam.id;

  const reloadRecords = useCallback(async () => {
    const data = await getPlayerFitnessRecords(playerId);
    setRecords(data);
  }, [playerId]);

  useEffect(() => {
    if (teamLoading || !currentTeam) return;
    const load = async () => {
      try {
        const [data, teamId] = await Promise.all([
          getPlayerFitnessRecords(playerId),
          getPlayerTeamId(playerId),
        ]);
        setRecords(data);
        setPlayerTeamId(teamId);
      } catch {
        setError("データの取得に失敗しました");
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [playerId, currentTeam, teamLoading]);

  // 修正フォームを開いたら、ページの一番上までスクロールする（履歴はページの下にあるため）。
  // フォームは常に内容の先頭にあるので、一番上へ戻せばモバイルの固定ヘッダーの高さに関係なく
  // 見出し「記録を修正」と測定日の欄が見える（scrollIntoView だと固定ヘッダーの下に隠れる）
  useEffect(() => {
    if (form.mode === "edit") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [form]);

  const latestValues = useMemo(() => getFitnessLatestValues(records), [records]);
  const recordsNewestFirst = useMemo(
    () => [...records].sort(compareRecordsChronologically).reverse(),
    [records]
  );

  const openCreate = () => {
    setFormError(null);
    setForm((prev) => (prev.mode === "closed" ? { mode: "create" } : { mode: "closed" }));
  };

  const openEdit = (record: PlayerFitnessRecord) => {
    if (!canEdit) return;
    setFormError(null);
    setForm({ mode: "edit", record });
  };

  const closeForm = () => {
    setFormError(null);
    setForm({ mode: "closed" });
  };

  /** 保存・削除のあとに読み込み直す。失敗しても保存・削除は成功しているので、別のメッセージを出す */
  const refreshAfterChange = async () => {
    try {
      await reloadRecords();
      setReloadError(null);
    } catch {
      setReloadError("最新の記録を読み込めませんでした。ページを開き直してください。");
    }
  };

  const handleSubmit = async (values: FitnessRecordFormValues) => {
    if (!currentTeam || !canEdit || form.mode === "closed") return;
    setIsSaving(true);
    setFormError(null);
    try {
      if (form.mode === "edit") {
        await updatePlayerFitnessRecord(form.record.id, values);
      } else {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) throw new Error(LOGIN_REQUIRED_MESSAGE);
        await createPlayerFitnessRecord({
          team_id: currentTeam.id,
          player_id: playerId,
          measured_at: values.measured_at,
          sprint_50m: values.sprint_50m ?? undefined,
          throw_distance: values.throw_distance ?? undefined,
          softball_throw: values.softball_throw ?? undefined,
          standing_jump: values.standing_jump ?? undefined,
          sit_ups: values.sit_ups ?? undefined,
          shuttle_run: values.shuttle_run ?? undefined,
          flexibility: values.flexibility ?? undefined,
          grip_strength: values.grip_strength ?? undefined,
          recorded_by: user.id,
        });
      }
    } catch (err) {
      setFormError(
        err instanceof Error && err.message === LOGIN_REQUIRED_MESSAGE
          ? LOGIN_REQUIRED_MESSAGE
          : toMeasurementErrorMessage(err, "記録の保存に失敗しました")
      );
      setIsSaving(false);
      return;
    }
    // 保存は成功。フォームを閉じてから読み込み直す（読み込みの失敗を保存の失敗として扱わない）
    setIsSaving(false);
    setForm({ mode: "closed" });
    await refreshAfterChange();
  };

  const handleDelete = async () => {
    if (!canEdit || form.mode !== "edit") return;
    setIsSaving(true);
    setFormError(null);
    try {
      await deletePlayerFitnessRecord(form.record.id);
    } catch (err) {
      setFormError(toMeasurementErrorMessage(err, "記録の削除に失敗しました"));
      setIsSaving(false);
      return;
    }
    // 削除は成功。フォームを閉じてから読み込み直す
    setIsSaving(false);
    setForm({ mode: "closed" });
    await refreshAfterChange();
  };

  if (teamLoading || isLoading) return <Loading className="min-h-screen" />;
  if (error && records.length === 0) return <ErrorDisplay message={error} />;

  return (
    <div className="flex flex-col">
      {/* ヘッダー */}
      <div className="flex items-center justify-between border-b border-gray-200 bg-white px-4 py-3">
        <div className="flex items-center gap-2">
          <Link href={`/players/${playerId}`} className="p-1" aria-label="選手ページに戻る">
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
          <h2 className="text-base font-bold text-gray-900">体力測定</h2>
        </div>
        {canEdit && (
          <Button size="sm" onClick={openCreate}>
            {form.mode === "closed" ? "+ 記録" : "閉じる"}
          </Button>
        )}
      </div>

      <div className="space-y-4 p-4">
        {reloadError && (
          <div className="rounded-lg bg-amber-50 p-3 text-xs text-amber-700" role="status">
            {reloadError}
          </div>
        )}

        {/* 入力フォーム（新規記録・修正） */}
        {canEdit && form.mode !== "closed" && (
          <div>
            <FitnessRecordForm
              key={form.mode === "edit" ? form.record.id : "create"}
              record={form.mode === "edit" ? form.record : undefined}
              isSaving={isSaving}
              error={formError}
              onSubmit={handleSubmit}
              onDelete={form.mode === "edit" ? handleDelete : undefined}
              onCancel={closeForm}
            />
          </div>
        )}

        {records.length > 0 && (
          <>
            {/* 最新結果（8種目・4列×2行） */}
            <FitnessLatestGrid values={latestValues} />

            {/* 推移グラフ（値のある種目だけ） */}
            <FitnessTrendCharts records={records} />

            {/* 測定履歴 */}
            <FitnessHistoryTable
              records={recordsNewestFirst}
              canEdit={canEdit}
              onEdit={openEdit}
            />
          </>
        )}

        {records.length === 0 && form.mode === "closed" && (
          <div className="py-12 text-center text-sm text-gray-400">
            体力測定の記録がありません
          </div>
        )}
      </div>
    </div>
  );
}
