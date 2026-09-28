"use client";

import { useState, useEffect, useCallback } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import dynamic from "next/dynamic";

const StatsLineChart = dynamic(
  () => import("@/components/features/charts/LineChart").then((m) => ({ default: m.StatsLineChart })),
  { ssr: false, loading: () => <div className="h-[200px] animate-pulse rounded-lg bg-gray-100" /> }
);
import {
  MeasurementForm,
  type MeasurementFormValues,
} from "@/components/features/measurements/measurement-form";
import { RecordHistoryRow } from "@/components/features/measurements/record-history-row";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { usePermission } from "@/hooks/usePermission";
import { supabase } from "@/lib/supabase/client";
import {
  getPlayerMeasurements,
  getPlayerTeamId,
  createPlayerMeasurement,
  updatePlayerMeasurement,
  deletePlayerMeasurement,
  getMyChildren,
} from "@/lib/supabase/queries/players";
import { formatMeasuredAt } from "@/lib/utils/fitness-records";
import { toMeasurementErrorMessage } from "@/lib/utils/measurement-errors";
import type { PlayerMeasurement } from "@/types";

const LOGIN_REQUIRED_MESSAGE = "ログインが必要です";

/** フォームの状態（閉じている / 新規記録 / 修正） */
type FormState =
  | { mode: "closed" }
  | { mode: "create" }
  | { mode: "edit"; record: PlayerMeasurement };

export default function MeasurementsPage() {
  const params = useParams();
  const playerId = params.playerId as string;
  const { currentTeam, currentMembership, isLoading: teamLoading } = useCurrentTeam();
  const { hasPermission } = usePermission(currentMembership?.permission_group ?? null, currentMembership?.is_admin ?? false);
  const [records, setRecords] = useState<PlayerMeasurement[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [form, setForm] = useState<FormState>({ mode: "closed" });
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  // 保存・削除は成功したが、そのあとの再読み込みに失敗したときのメッセージ
  const [reloadError, setReloadError] = useState<string | null>(null);

  const reloadRecords = useCallback(async () => {
    const data = await getPlayerMeasurements(playerId);
    setRecords(data);
  }, [playerId]);

  useEffect(() => {
    if (teamLoading || !currentTeam) return;
    const load = async () => {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) {
          setError("ログインが必要です");
          setIsLoading(false);
          return;
        }

        const [data, playerTeamId, myChildren] = await Promise.all([
          getPlayerMeasurements(playerId),
          getPlayerTeamId(playerId),
          getMyChildren(user.id, currentTeam.id),
        ]);
        setRecords(data);

        // 権限チェック（RLS の player_measurements_* と同じ範囲）:
        // この選手が現在のチームの選手で、かつ監督・コーチ・チーム管理者（is_admin）か、
        // 自分の子（現在のチームでの紐づけ）の保護者。
        // useCurrentTeam は在籍中（is_active）のメンバーシップだけを返す。
        const isAdmin = hasPermission(["director", "coach"]);
        const isMyChild = myChildren.some(
          (c) => c.players?.id === playerId || c.player_id === playerId
        );
        setCanEdit(playerTeamId === currentTeam.id && (isAdmin || isMyChild));
      } catch {
        setError("データの取得に失敗しました");
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [playerId, currentTeam, teamLoading, hasPermission]);

  // 修正フォームを開いたら、ページの一番上までスクロールする（履歴はページの下にあるため）。
  // フォームは常に内容の先頭にあるので、一番上へ戻せばモバイルの固定ヘッダーの高さに関係なく
  // 見出し「記録を修正」と測定日の欄が見える（scrollIntoView だと固定ヘッダーの下に隠れる）
  useEffect(() => {
    if (form.mode === "edit") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [form]);

  const openCreate = () => {
    setFormError(null);
    setForm((prev) => (prev.mode === "closed" ? { mode: "create" } : { mode: "closed" }));
  };

  const openEdit = (record: PlayerMeasurement) => {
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

  const handleSubmit = async (values: MeasurementFormValues) => {
    if (!currentTeam || !canEdit || form.mode === "closed") return;
    setIsSaving(true);
    setFormError(null);
    try {
      if (form.mode === "edit") {
        await updatePlayerMeasurement(form.record.id, values);
      } else {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) throw new Error(LOGIN_REQUIRED_MESSAGE);
        await createPlayerMeasurement({
          team_id: currentTeam.id,
          player_id: playerId,
          measured_at: values.measured_at,
          height_cm: values.height_cm ?? undefined,
          weight_kg: values.weight_kg ?? undefined,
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
      await deletePlayerMeasurement(form.record.id);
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

  const latest = records.length > 0 ? records[records.length - 1] : null;
  const prev = records.length > 1 ? records[records.length - 2] : null;
  const heightDiff = latest && prev && latest.height_cm != null && prev.height_cm != null
    ? latest.height_cm - prev.height_cm
    : null;
  const weightDiff = latest && prev && latest.weight_kg != null && prev.weight_kg != null
    ? latest.weight_kg - prev.weight_kg
    : null;

  const chartData = records.map((r) => ({
    measured_at: r.measured_at.slice(0, 7).replace("-", "/"),
    height_cm: r.height_cm ?? null,
    weight_kg: r.weight_kg ?? null,
  }));

  return (
    <div className="flex flex-col">
      {/* ヘッダー */}
      <div className="flex items-center justify-between border-b border-gray-200 bg-white px-4 py-3">
        <div className="flex items-center gap-2">
          <Link href={`/players/${playerId}`} className="p-1">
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
          <h2 className="text-base font-bold text-gray-900">身体測定</h2>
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
            <MeasurementForm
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

        {/* 最新データ */}
        {latest && (
          <div className="grid grid-cols-2 gap-3">
            <Card>
              <CardContent className="p-4 text-center">
                <div className="text-2xl font-bold text-gray-900">
                  {latest.height_cm ?? "-"}
                  <span className="text-sm font-normal text-gray-500">cm</span>
                </div>
                <div className="text-xs text-gray-500">身長</div>
                {heightDiff != null && (
                  <div
                    className={`mt-1 text-xs font-medium ${heightDiff >= 0 ? "text-green-600" : "text-red-600"}`}
                  >
                    {heightDiff >= 0 ? "+" : ""}
                    {heightDiff.toFixed(1)}cm
                  </div>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4 text-center">
                <div className="text-2xl font-bold text-gray-900">
                  {latest.weight_kg ?? "-"}
                  <span className="text-sm font-normal text-gray-500">kg</span>
                </div>
                <div className="text-xs text-gray-500">体重</div>
                {weightDiff != null && (
                  <div
                    className={`mt-1 text-xs font-medium ${weightDiff >= 0 ? "text-green-600" : "text-red-600"}`}
                  >
                    {weightDiff >= 0 ? "+" : ""}
                    {weightDiff.toFixed(1)}kg
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}

        {/* 身長推移 */}
        {chartData.length > 0 && chartData.some((d) => d.height_cm != null) && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">身長推移</CardTitle>
            </CardHeader>
            <CardContent>
              <StatsLineChart
                data={chartData}
                xAxisKey="measured_at"
                datasets={[
                  { dataKey: "height_cm", label: "身長(cm)", color: "#16a34a" },
                ]}
                height={200}
                yAxisLabel="cm"
              />
            </CardContent>
          </Card>
        )}

        {/* 体重推移 */}
        {chartData.length > 0 && chartData.some((d) => d.weight_kg != null) && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">体重推移</CardTitle>
            </CardHeader>
            <CardContent>
              <StatsLineChart
                data={chartData}
                xAxisKey="measured_at"
                datasets={[
                  { dataKey: "weight_kg", label: "体重(kg)", color: "#2563eb" },
                ]}
                height={200}
                yAxisLabel="kg"
              />
            </CardContent>
          </Card>
        )}

        {/* 記録一覧 */}
        {records.length > 0 && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">測定履歴</CardTitle>
              {canEdit && (
                <p className="text-[11px] text-gray-500">行をタップすると修正・削除できます</p>
              )}
            </CardHeader>
            <CardContent className="px-2 pb-4">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-gray-200">
                    <th className="px-2 py-1.5 text-left font-medium text-gray-500">
                      測定日
                    </th>
                    <th className="px-2 py-1.5 text-right font-medium text-gray-500">
                      身長
                    </th>
                    <th className="px-2 py-1.5 text-right font-medium text-gray-500">
                      体重
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {[...records].reverse().map((m) => (
                    <RecordHistoryRow
                      key={m.id}
                      dateLabel={formatMeasuredAt(m.measured_at)}
                      canEdit={canEdit}
                      onEdit={() => openEdit(m)}
                    >
                      <td className="px-2 py-1.5 text-right font-medium">
                        {m.height_cm != null ? `${m.height_cm} cm` : "-"}
                      </td>
                      <td className="px-2 py-1.5 text-right font-medium">
                        {m.weight_kg != null ? `${m.weight_kg} kg` : "-"}
                      </td>
                    </RecordHistoryRow>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        )}

        {records.length === 0 && form.mode === "closed" && (
          <div className="py-12 text-center text-sm text-gray-400">
            身体測定の記録がありません
          </div>
        )}
      </div>
    </div>
  );
}
