"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { usePermission } from "@/hooks/usePermission";
import { getErrorMessage } from "@/lib/supabase/error-handler";
import {
  getAccountingPeriods,
  setAccountingPeriods,
} from "@/lib/supabase/queries/accounting";
import {
  ACCOUNTING_PERIOD_MAX_COUNT,
  ACCOUNTING_PERIOD_NAME_MAX_LENGTH,
  buildPeriodDefs,
  findPeriodInstance,
  formatPeriodRange,
  getPeriodInstance,
  type AccountingPeriodInput,
} from "@/lib/utils/accounting-period";
import { formatJstDateInput } from "@/lib/utils/datetime";

/** 入力中の 1 行（key は画面の描画用） */
type PeriodRow = AccountingPeriodInput & { key: string };

const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

/**
 * 会計期間（期）の設定。
 * 期の名前と始まりの月を登録する（例: 前期 = 4 月、後期 = 10 月）。
 * 1 行目の期の始まりが年度の始まりになり、各期は次の期の始まりの前月末まで
 */
export default function AccountingPeriodsPage() {
  const router = useRouter();
  const {
    currentTeam,
    currentMembership,
    isLoading: teamLoading,
  } = useCurrentTeam();
  const { canManageFees } = usePermission(
    currentMembership?.permission_group ?? null,
    currentMembership?.is_admin ?? false
  );
  const canManage = canManageFees();

  const [rows, setRows] = useState<PeriodRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const nextKeyRef = useRef(1);

  const newKey = () => `period-${nextKeyRef.current++}`;

  useEffect(() => {
    if (teamLoading) return;
    if (!currentMembership || !canManage) {
      router.replace("/");
      return;
    }
    if (!currentTeam) return;

    let cancelled = false;
    getAccountingPeriods(currentTeam.id)
      .then((periods) => {
        if (cancelled) return;
        setRows(
          periods.map((period) => ({
            key: `period-${nextKeyRef.current++}`,
            name: period.name,
            startMonth: String(period.start_month),
          }))
        );
      })
      .catch(() => {
        if (!cancelled) setError("会計期間の取得に失敗しました");
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentTeam, currentMembership, teamLoading, canManage, router]);

  const updateRow = (key: string, patch: Partial<AccountingPeriodInput>) => {
    setRows((prev) =>
      prev.map((row) => (row.key === key ? { ...row, ...patch } : row))
    );
    setSaved(false);
  };

  const handleSave = async () => {
    if (!currentTeam) return;
    const built = buildPeriodDefs(rows);
    if (built.error !== null) {
      setFormError(built.error);
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const periods = await setAccountingPeriods(currentTeam.id, built.defs);
      // 保存後の順番（年度の始まりから）で並べ直す
      setRows(
        [...periods]
          .sort((a, b) => a.sort_order - b.sort_order)
          .map((period) => ({
            key: newKey(),
            name: period.name,
            startMonth: String(period.start_month),
          }))
      );
      setSaved(true);
    } catch (err) {
      setFormError(`会計期間の保存に失敗しました（${getErrorMessage(err)}）`);
    } finally {
      setSaving(false);
    }
  };

  if (teamLoading || isLoading) return <Loading className="min-h-screen" />;
  if (error) return <ErrorDisplay message={error} />;

  // 入力中の内容での、今年度の期の範囲（入力に誤りがある間は出さない）
  const preview = buildPeriodDefs(rows);
  const today = formatJstDateInput(new Date());
  const currentPeriod =
    preview.error === null ? findPeriodInstance(preview.defs, today) : null;
  const previewPeriods =
    preview.error === null && currentPeriod
      ? preview.defs.map((_, index) =>
          getPeriodInstance(preview.defs, currentPeriod.fiscalYear, index)
        )
      : [];

  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-2 border-b border-gray-200 bg-white px-4 py-3">
        <Link
          href="/accounting"
          className="text-gray-400"
          aria-label="会計に戻る"
        >
          <svg
            className="h-5 w-5"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={1.5}
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M15.75 19.5 8.25 12l7.5-7.5"
            />
          </svg>
        </Link>
        <h2 className="text-base font-bold text-gray-900">会計期間</h2>
      </div>

      <div className="space-y-4 p-4">
        <Card className="p-4">
          <p className="text-xs text-gray-500">
            期の名前と始まりの月を登録します（例: 前期 = 4月、後期 = 10月）。1
            行目の期の始まりが年度の始まりになり、各期は次の期が始まる前の月末までです。
          </p>

          {rows.length === 0 ? (
            <p className="mt-4 text-sm text-gray-400">
              会計期間は設定されていません
            </p>
          ) : (
            <ul className="mt-4 space-y-3">
              {rows.map((row, index) => (
                <li key={row.key} className="flex items-end gap-2">
                  <div className="min-w-0 flex-1">
                    <Input
                      label={index === 0 ? "期の名前" : undefined}
                      aria-label={`${index + 1} 行目の期の名前`}
                      value={row.name}
                      maxLength={ACCOUNTING_PERIOD_NAME_MAX_LENGTH}
                      placeholder={index === 0 ? "前期" : "後期"}
                      onChange={(e) =>
                        updateRow(row.key, { name: e.target.value })
                      }
                    />
                  </div>
                  <div className="w-28 shrink-0">
                    <Select
                      label={index === 0 ? "始まりの月" : undefined}
                      aria-label={`${index + 1} 行目の始まりの月`}
                      value={row.startMonth}
                      onChange={(e) =>
                        updateRow(row.key, { startMonth: e.target.value })
                      }
                    >
                      <option value="">選択</option>
                      {MONTHS.map((month) => (
                        <option key={month} value={String(month)}>
                          {month}月
                        </option>
                      ))}
                    </Select>
                  </div>
                  <button
                    type="button"
                    aria-label={`${index + 1} 行目を削除`}
                    className="mb-1 shrink-0 rounded p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
                    onClick={() => {
                      setRows((prev) => prev.filter((r) => r.key !== row.key));
                      setSaved(false);
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-3"
            disabled={rows.length >= ACCOUNTING_PERIOD_MAX_COUNT}
            onClick={() => {
              setRows((prev) => [
                ...prev,
                { key: newKey(), name: "", startMonth: "" },
              ]);
              setSaved(false);
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            期を追加
          </Button>
        </Card>

        {previewPeriods.length > 0 && (
          <Card className="p-4">
            <h3 className="text-sm font-medium text-gray-900">
              この設定での期間
            </h3>
            <ul className="mt-2 space-y-1">
              {previewPeriods.map(
                (period) =>
                  period && (
                    <li
                      key={period.key}
                      className="flex items-center justify-between text-sm"
                    >
                      <span className="text-gray-900">{period.label}</span>
                      <span className="text-xs text-gray-500">
                        {formatPeriodRange(period)}
                      </span>
                    </li>
                  )
              )}
            </ul>
          </Card>
        )}

        {formError && (
          <p
            className="rounded bg-red-50 px-2 py-1.5 text-xs text-red-700"
            role="alert"
          >
            {formError}
          </p>
        )}
        {saved && (
          <p
            className="rounded bg-green-50 px-2 py-1.5 text-xs text-green-800"
            role="status"
          >
            会計期間を保存しました
          </p>
        )}

        <Button className="w-full" onClick={handleSave} disabled={saving}>
          {saving ? "保存中..." : "保存"}
        </Button>
      </div>
    </div>
  );
}
