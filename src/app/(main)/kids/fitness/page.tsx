"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { usePermission } from "@/hooks/usePermission";
import { getTeamFitnessRecords } from "@/lib/supabase/queries/players";
import {
  FITNESS_FIELDS,
  type FitnessFieldKey,
} from "@/lib/utils/fitness-fields";

/** 測定日 × 種目ごとの入力済み人数サマリー */
interface MeasurementSummary {
  measuredAt: string;
  field: FitnessFieldKey;
  label: string;
  unit: string;
  count: number;
}

export default function KidsFitnessPage() {
  const { currentTeam, currentMembership, isLoading: teamLoading } =
    useCurrentTeam();
  const { canInputMeasurements } = usePermission(
    currentMembership?.permission_group ?? null,
    currentMembership?.is_admin ?? false
  );
  const [summaries, setSummaries] = useState<MeasurementSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const canInput = canInputMeasurements();

  useEffect(() => {
    if (teamLoading || !currentTeam) return;
    const load = async () => {
      try {
        const records = await getTeamFitnessRecords(currentTeam.id);

        // 測定日 × 種目ごとに「値が入っている選手数」を集計する
        const countMap = new Map<string, number>();
        const dateOrder: string[] = [];
        for (const record of records) {
          if (!dateOrder.includes(record.measured_at)) {
            dateOrder.push(record.measured_at);
          }
          for (const field of FITNESS_FIELDS) {
            if (record[field.key] == null) continue;
            const key = `${record.measured_at}|${field.key}`;
            countMap.set(key, (countMap.get(key) ?? 0) + 1);
          }
        }

        // 新しい日付順（取得時にソート済み）→ 種目定義順で並べる
        const result: MeasurementSummary[] = [];
        for (const measuredAt of dateOrder) {
          for (const field of FITNESS_FIELDS) {
            const count = countMap.get(`${measuredAt}|${field.key}`);
            if (!count) continue;
            result.push({
              measuredAt,
              field: field.key,
              label: field.label,
              unit: field.unit,
              count,
            });
          }
        }
        setSummaries(result);
      } catch {
        setError("測定記録の取得に失敗しました");
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [currentTeam, teamLoading]);

  if (teamLoading || isLoading) return <Loading className="min-h-screen" />;
  if (error) return <ErrorDisplay message={error} />;

  return (
    <div className="flex flex-col">
      {/* ヘッダー */}
      <div className="flex items-center gap-2 border-b border-gray-200 bg-white px-4 py-3">
        <Link
          href="/kids"
          className="flex h-10 w-10 items-center justify-center rounded-full"
          aria-label="キッズメニューに戻る"
        >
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

      <div className="space-y-4 p-4">
        {/* 一括入力（director / coach / is_admin のみ） */}
        {canInput && (
          <Link href="/kids/fitness/bulk-entry" className="block">
            <Button className="w-full">📝 一括入力（チーム全員分）</Button>
          </Link>
        )}

        {/* 過去の測定記録一覧 */}
        <div>
          <h3 className="mb-2 text-sm font-bold text-gray-700">測定記録</h3>
          {summaries.length === 0 ? (
            <div className="py-12 text-center text-sm text-gray-400">
              体力測定の記録がまだありません
              {canInput && (
                <p className="mt-1 text-xs">
                  「一括入力」からチーム全員の記録を登録できます
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {summaries.map((summary) => {
                const content = (
                  <Card className="transition-colors hover:bg-gray-50">
                    <CardContent className="flex items-center justify-between p-3">
                      <div>
                        <div className="text-sm font-medium text-gray-900">
                          {summary.label}
                        </div>
                        <div className="text-xs text-gray-500">
                          {summary.measuredAt.replaceAll("-", "/")}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-gray-600">
                          入力済み {summary.count}人
                        </span>
                        {canInput && (
                          <svg
                            className="h-4 w-4 text-gray-400"
                            fill="none"
                            viewBox="0 0 24 24"
                            strokeWidth={2}
                            stroke="currentColor"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              d="m8.25 4.5 7.5 7.5-7.5 7.5"
                            />
                          </svg>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
                // 入力権限があればタップで該当日・該当種目の編集（一括入力のプリフィル）へ
                return canInput ? (
                  <Link
                    key={`${summary.measuredAt}-${summary.field}`}
                    href={`/kids/fitness/bulk-entry?date=${summary.measuredAt}&field=${summary.field}`}
                    className="block"
                  >
                    {content}
                  </Link>
                ) : (
                  <div key={`${summary.measuredAt}-${summary.field}`}>
                    {content}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
