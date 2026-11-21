"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ErrorDisplay } from "@/components/ui/error-display";
import { Input } from "@/components/ui/input";
import { Loading } from "@/components/ui/loading";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { usePermission } from "@/hooks/usePermission";
import { sendNotification } from "@/lib/notifications/send";
import { getErrorMessage } from "@/lib/supabase/error-handler";
import {
  createPeriodInvoices,
  getAccountingPeriods,
  getFeeSettings,
  getPeriodBilledPlayerIds,
  getPeriodBillingPlayers,
} from "@/lib/supabase/queries/accounting";
import {
  findPeriodInstance,
  formatPeriodRange,
  listPeriodInstances,
  type AccountingPeriodDef,
} from "@/lib/utils/accounting-period";
import { formatJstDateInput, formatJstDateSlash } from "@/lib/utils/datetime";
import {
  buildPeriodInvoices,
  chooseDefaultGuardians,
  formatGrade,
  getFeeAmountForGrade,
  type BillingPlayer,
  type PeriodBillingSelection,
} from "@/lib/utils/period-billing";
import type { FeeSetting } from "@/types";

/**
 * 期の会費の請求作成。
 * 期と会費設定を選ぶと、選手ごとに学年別の金額を計算する。
 * 請求は選手ごとに選んだ保護者 1 人あてに作り、同じ保護者あての選手（兄弟）は 1 通にまとめる
 */
export default function CreatePeriodInvoicePage() {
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

  const [periodDefs, setPeriodDefs] = useState<AccountingPeriodDef[]>([]);
  const [feeSettings, setFeeSettings] = useState<FeeSetting[]>([]);
  const [players, setPlayers] = useState<BillingPlayer[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedPeriodKey, setSelectedPeriodKey] = useState<string | null>(
    null
  );
  const [selectedFeeId, setSelectedFeeId] = useState<string | null>(null);
  /** 件名（null の間は「期の名前 + 会費の名前」を自動で入れる） */
  const [titleInput, setTitleInput] = useState<string | null>(null);
  const [dueDate, setDueDate] = useState("");
  const [notes, setNotes] = useState("");

  /** 請求済みの選手（選んだ期・会費設定ごとに取得する） */
  const [billed, setBilled] = useState<{
    key: string;
    playerIds: string[];
  } | null>(null);
  const [billedError, setBilledError] = useState(false);
  /** 利用者が変えた選択（変えていない選手は初期値を使う） */
  const [checkedOverrides, setCheckedOverrides] = useState<
    Record<string, boolean>
  >({});
  const [guardianOverrides, setGuardianOverrides] = useState<
    Record<string, string>
  >({});

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (teamLoading) return;
    if (!currentMembership || !canManage) {
      router.replace("/");
      return;
    }
    if (!currentTeam) return;

    let cancelled = false;
    Promise.all([
      getAccountingPeriods(currentTeam.id),
      getFeeSettings(currentTeam.id),
      getPeriodBillingPlayers(currentTeam.id),
    ])
      .then(([periods, fees, billingPlayers]) => {
        if (cancelled) return;
        setPeriodDefs(periods);
        // 期の会費に使えるのは、有効な「期ごと」の会費設定
        setFeeSettings(
          fees.filter((fee) => fee.is_active && fee.frequency === "per_period")
        );
        setPlayers(billingPlayers);
      })
      .catch(() => {
        if (!cancelled) setError("データの取得に失敗しました");
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentTeam, currentMembership, teamLoading, canManage, router]);

  // 期の選択肢（今日を含む期を中心に、次の期と過去 1 年分）
  const periodOptions = useMemo(
    () =>
      listPeriodInstances(periodDefs, formatJstDateInput(new Date()), {
        past: Math.max(periodDefs.length, 1),
        future: 1,
      }),
    [periodDefs]
  );
  const selectedPeriod = useMemo(
    () =>
      periodOptions.find((period) => period.key === selectedPeriodKey) ??
      findPeriodInstance(periodDefs, formatJstDateInput(new Date())),
    [periodOptions, periodDefs, selectedPeriodKey]
  );
  const selectedFee =
    feeSettings.find((fee) => fee.id === selectedFeeId) ??
    feeSettings[0] ??
    null;

  const teamId = currentTeam?.id;
  const feeId = selectedFee?.id;
  const periodStart = selectedPeriod?.startDate;
  const billedKey = feeId && periodStart ? `${feeId}:${periodStart}` : null;

  // 選んだ期・会費設定で請求済みの選手を取得する
  useEffect(() => {
    if (!teamId || !feeId || !periodStart) return;
    let cancelled = false;
    setBilledError(false);
    getPeriodBilledPlayerIds(teamId, feeId, periodStart)
      .then((playerIds) => {
        if (!cancelled)
          setBilled({ key: `${feeId}:${periodStart}`, playerIds });
      })
      .catch(() => {
        if (!cancelled) setBilledError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [teamId, feeId, periodStart]);

  const billedReady = billed !== null && billed.key === billedKey;
  const billedIds = useMemo(
    () => new Set(billedReady && billed ? billed.playerIds : []),
    [billedReady, billed]
  );
  const defaultGuardians = useMemo(
    () => chooseDefaultGuardians(players),
    [players]
  );

  /** 選手ごとの表示・請求の内容 */
  const rows = useMemo(
    () =>
      players.map((player) => {
        const amount = selectedFee
          ? getFeeAmountForGrade(
              selectedFee.amount,
              selectedFee.fee_setting_grade_amounts ?? [],
              player.grade
            )
          : 0;
        const override = guardianOverrides[player.id];
        const guardianUserId =
          override && player.guardians.some((g) => g.userId === override)
            ? override
            : defaultGuardians[player.id];
        const isBilled = billedIds.has(player.id);
        // 請求できない選手: 請求済み・保護者が未登録・会費が 0 円
        const selectable = !isBilled && guardianUserId !== null && amount > 0;
        const checked = selectable && (checkedOverrides[player.id] ?? true);
        return {
          player,
          amount,
          guardianUserId,
          isBilled,
          selectable,
          checked,
        };
      }),
    [
      players,
      selectedFee,
      guardianOverrides,
      defaultGuardians,
      billedIds,
      checkedOverrides,
    ]
  );

  const selections: PeriodBillingSelection[] = rows.flatMap((row) =>
    row.checked && row.guardianUserId
      ? [
          {
            player: row.player,
            guardianUserId: row.guardianUserId,
            amount: row.amount,
          },
        ]
      : []
  );
  const drafts = selectedFee
    ? buildPeriodInvoices(selections, selectedFee.name)
    : [];
  const grandTotal = drafts.reduce((sum, draft) => sum + draft.total, 0);
  const guardianNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const player of players) {
      for (const guardian of player.guardians)
        names.set(guardian.userId, guardian.displayName);
    }
    return names;
  }, [players]);

  const defaultTitle =
    selectedPeriod && selectedFee
      ? `${selectedPeriod.label} ${selectedFee.name}`
      : "";
  const title = titleInput ?? defaultTitle;
  const selectableRows = rows.filter((row) => row.selectable);

  /** 期・会費設定を変えたら、選手の選択を初期値に戻す（請求済みの選手が変わるため） */
  const resetSelection = () => {
    setCheckedOverrides({});
    setSubmitError(null);
  };

  const setAllChecked = (checked: boolean) => {
    setCheckedOverrides(
      Object.fromEntries(selectableRows.map((row) => [row.player.id, checked]))
    );
  };

  const handleSubmit = async () => {
    if (
      !currentTeam ||
      !selectedPeriod ||
      !selectedFee ||
      drafts.length === 0 ||
      !billedReady
    )
      return;
    if (title.trim() === "") {
      setSubmitError("件名を入力してください");
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      await createPeriodInvoices({
        team_id: currentTeam.id,
        fee_setting_id: selectedFee.id,
        title: title.trim(),
        due_date: dueDate || null,
        notes: notes.trim() || null,
        period_label: selectedPeriod.label,
        period_start: selectedPeriod.startDate,
        period_end: selectedPeriod.endDate,
        invoices: drafts,
      });

      // 通知は金額ごとにまとめて送る（金額が本文に入るため）
      const targetsByTotal = new Map<number, string[]>();
      for (const draft of drafts) {
        targetsByTotal.set(draft.total, [
          ...(targetsByTotal.get(draft.total) ?? []),
          draft.targetUserId,
        ]);
      }
      for (const [total, targetUserIds] of targetsByTotal) {
        void sendNotification({
          team_id: currentTeam.id,
          notification_type: "payment",
          title: `新しい請求: ${title.trim()}`,
          message_body: `¥${total.toLocaleString()} 期限: ${dueDate ? formatJstDateSlash(dueDate) : "未設定"}`,
          link: "/accounting/invoices",
          target_user_ids: targetUserIds,
          meta: { amount: total },
        });
      }

      router.push("/accounting/invoices");
    } catch (err) {
      setSubmitError(`請求の作成に失敗しました（${getErrorMessage(err)}）`);
      setSubmitting(false);
    }
  };

  if (teamLoading || isLoading) return <Loading className="min-h-screen" />;
  if (error) return <ErrorDisplay message={error} />;

  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-2 border-b border-gray-200 bg-white px-4 py-3">
        <Link
          href="/accounting/invoices/create"
          className="text-gray-400"
          aria-label="請求作成に戻る"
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
        <h2 className="text-base font-bold text-gray-900">期会費の請求</h2>
      </div>

      <div className="space-y-4 p-4">
        {!selectedPeriod ? (
          <Card className="p-4">
            <p className="text-sm text-gray-700">
              会計期間が設定されていません。
            </p>
            <Link
              href="/accounting/periods"
              className="mt-2 inline-block text-sm font-medium text-green-600"
            >
              会計期間を設定する
            </Link>
          </Card>
        ) : !selectedFee ? (
          <Card className="p-4">
            <p className="text-sm text-gray-700">
              頻度が「期ごと」の有効な会費設定がありません。会費設定で追加してください。
            </p>
            <Link
              href="/accounting/fees"
              className="mt-2 inline-block text-sm font-medium text-green-600"
            >
              会費設定を開く
            </Link>
          </Card>
        ) : (
          <>
            <Card className="p-4">
              <div className="space-y-3">
                <div>
                  <Select
                    label="請求する期"
                    value={selectedPeriod.key}
                    onChange={(e) => {
                      setSelectedPeriodKey(e.target.value);
                      resetSelection();
                    }}
                  >
                    {periodOptions.map((period) => (
                      <option key={period.key} value={period.key}>
                        {period.label}
                      </option>
                    ))}
                  </Select>
                  <p className="mt-1 text-xs text-gray-500">
                    {formatPeriodRange(selectedPeriod)}
                  </p>
                </div>
                <Select
                  label="会費"
                  value={selectedFee.id}
                  onChange={(e) => {
                    setSelectedFeeId(e.target.value);
                    resetSelection();
                  }}
                >
                  {feeSettings.map((fee) => (
                    <option key={fee.id} value={fee.id}>
                      {fee.name}
                    </option>
                  ))}
                </Select>
                <Input
                  label="件名"
                  value={title}
                  onChange={(e) => setTitleInput(e.target.value)}
                />
                <Input
                  label="支払期限"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                />
                <Textarea
                  label="備考（任意）"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="補足説明があれば..."
                />
              </div>
            </Card>

            {/* 選手ごとの会費と請求先 */}
            <Card className="p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-medium text-gray-900">
                  請求する選手
                </h3>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setAllChecked(true)}
                  >
                    すべて選択
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setAllChecked(false)}
                  >
                    すべて解除
                  </Button>
                </div>
              </div>
              <p className="mt-1 text-xs text-gray-500">
                金額は学年別の会費設定から計算します。請求先が同じ選手（兄弟）は
                1 通にまとめます。
              </p>
              {billedError && (
                <p
                  className="mt-2 rounded bg-red-50 px-2 py-1.5 text-xs text-red-700"
                  role="alert"
                >
                  請求済みの選手を確認できませんでした。画面を読み込み直してください。
                </p>
              )}

              {rows.length === 0 ? (
                <p className="mt-3 text-sm text-gray-400">
                  在籍中の選手がいません
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-gray-100">
                  {rows.map((row) => {
                    const { player } = row;
                    const checkboxId = `period-billing-${player.id}`;
                    return (
                      <li key={player.id} className="py-2.5">
                        <div className="flex items-center gap-3">
                          <input
                            id={checkboxId}
                            type="checkbox"
                            checked={row.checked}
                            disabled={!row.selectable}
                            onChange={(e) =>
                              setCheckedOverrides((prev) => ({
                                ...prev,
                                [player.id]: e.target.checked,
                              }))
                            }
                            className="h-4 w-4 rounded border-gray-300 text-green-600 disabled:opacity-40"
                          />
                          <label
                            htmlFor={checkboxId}
                            className="min-w-0 flex-1 text-sm text-gray-900"
                          >
                            {formatGrade(player.grade) && (
                              <span className="mr-1.5 text-xs text-gray-500">
                                {formatGrade(player.grade)}
                              </span>
                            )}
                            {player.name}
                          </label>
                          {row.isBilled ? (
                            <Badge variant="default">請求済み</Badge>
                          ) : (
                            <span className="shrink-0 text-sm font-medium tabular-nums text-gray-900">
                              ¥{row.amount.toLocaleString()}
                            </span>
                          )}
                        </div>
                        <div className="ml-7 mt-1">
                          {player.guardians.length === 0 ? (
                            <p className="text-xs text-orange-600">
                              保護者が登録されていないため請求できません
                            </p>
                          ) : player.guardians.length === 1 ? (
                            <p className="text-xs text-gray-500">
                              請求先: {player.guardians[0].displayName}
                            </p>
                          ) : (
                            <div className="flex items-center gap-2">
                              <span className="shrink-0 text-xs text-gray-500">
                                請求先:
                              </span>
                              <Select
                                aria-label={`${player.name} の請求先`}
                                className="h-8 py-1 text-xs"
                                value={row.guardianUserId ?? ""}
                                disabled={row.isBilled}
                                onChange={(e) =>
                                  setGuardianOverrides((prev) => ({
                                    ...prev,
                                    [player.id]: e.target.value,
                                  }))
                                }
                              >
                                {player.guardians.map((guardian) => (
                                  <option
                                    key={guardian.userId}
                                    value={guardian.userId}
                                  >
                                    {guardian.displayName}
                                  </option>
                                ))}
                              </Select>
                            </div>
                          )}
                          {!row.isBilled &&
                            player.guardians.length > 0 &&
                            row.amount === 0 && (
                              <p className="text-xs text-gray-500">
                                会費が 0 円のため請求しません
                              </p>
                            )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>

            {/* 作成する請求の確認 */}
            {drafts.length > 0 && (
              <Card className="bg-green-50 p-4">
                <p className="text-sm text-gray-700">
                  {drafts.length}通（選手 {selections.length}人）合計{" "}
                  <span className="font-bold">
                    ¥{grandTotal.toLocaleString()}
                  </span>
                </p>
                <ul className="mt-2 space-y-1">
                  {drafts.map((draft) => (
                    <li
                      key={draft.targetUserId}
                      className="flex items-start justify-between gap-3 text-xs text-gray-700"
                    >
                      <span className="min-w-0 break-words">
                        {guardianNames.get(draft.targetUserId) ?? "不明"}
                        {draft.items.length > 1 &&
                          `（${draft.items.length}人分）`}
                      </span>
                      <span className="shrink-0 tabular-nums">
                        ¥{draft.total.toLocaleString()}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}

            {submitError && (
              <p
                className="rounded bg-red-50 px-2 py-1.5 text-xs text-red-700"
                role="alert"
              >
                {submitError}
              </p>
            )}

            <Button
              className="w-full"
              size="lg"
              disabled={drafts.length === 0 || !billedReady || submitting}
              onClick={handleSubmit}
            >
              {submitting ? "作成中..." : `${drafts.length}通の請求を作成`}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
