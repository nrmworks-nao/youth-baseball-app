"use client";

import { useState, useEffect, useMemo, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { usePermission } from "@/hooks/usePermission";
import { supabase } from "@/lib/supabase/client";
import {
  getPlayers,
  getTeamFitnessRecordsByDate,
} from "@/lib/supabase/queries/players";
import {
  FITNESS_FIELDS,
  getFitnessField,
  isFitnessFieldKey,
  isValidFitnessValue,
  type FitnessFieldKey,
} from "@/lib/utils/fitness-fields";
import type { Player, PlayerFitnessRecord } from "@/types";

/** 今日の日付（ローカルタイム基準の YYYY-MM-DD。UTC 変換による日付ズレを避ける） */
function todayLocalDate(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate()
  ).padStart(2, "0")}`;
}

/** 学年の高い順 → フリガナ（なければ名前）順にソート */
function sortPlayers(players: Player[]): Player[] {
  return [...players].sort((a, b) => {
    const gradeA = a.grade ?? -1;
    const gradeB = b.grade ?? -1;
    if (gradeA !== gradeB) return gradeB - gradeA;
    const kanaA = a.name_kana || a.name;
    const kanaB = b.name_kana || b.name;
    return kanaA.localeCompare(kanaB, "ja");
  });
}

// useSearchParams を使うため Suspense 境界で包む（Next.js のビルド要件）
export default function BulkEntryPage() {
  return (
    <Suspense fallback={<Loading className="min-h-screen" />}>
      <BulkEntryContent />
    </Suspense>
  );
}

function BulkEntryContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { currentTeam, currentMembership, isLoading: teamLoading } =
    useCurrentTeam();
  const { canInputMeasurements } = usePermission(
    currentMembership?.permission_group ?? null,
    currentMembership?.is_admin ?? false
  );

  // 記録一覧からの遷移時はクエリパラメータで日付・種目をプリセット
  const paramDate = searchParams.get("date");
  const paramField = searchParams.get("field");

  const [measuredAt, setMeasuredAt] = useState<string>(() =>
    paramDate && /^\d{4}-\d{2}-\d{2}$/.test(paramDate)
      ? paramDate
      : todayLocalDate()
  );
  const [field, setField] = useState<FitnessFieldKey>(() =>
    paramField && isFitnessFieldKey(paramField) ? paramField : "sprint_50m"
  );
  const [players, setPlayers] = useState<Player[]>([]);
  // 選手ID → 入力中の値（文字列。空 = 未入力（スキップ））
  const [values, setValues] = useState<Record<string, string>>({});
  // 選択中の測定日の既存記録（選手ID → 行）
  const [existingRecords, setExistingRecords] = useState<
    Record<string, PlayerFitnessRecord>
  >({});
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState<string | null>(null);

  const fieldDef = getFitnessField(field);

  // 選手一覧の取得
  useEffect(() => {
    if (teamLoading || !currentTeam) return;
    getPlayers(currentTeam.id)
      .then((data) => setPlayers(sortPlayers(data)))
      .catch(() => setError("選手データの取得に失敗しました"))
      .finally(() => setIsLoading(false));
  }, [currentTeam, teamLoading]);

  // 測定日が変わったら既存記録を取得
  useEffect(() => {
    if (teamLoading || !currentTeam || !measuredAt) return;
    let cancelled = false;
    getTeamFitnessRecordsByDate(currentTeam.id, measuredAt)
      .then((records) => {
        if (cancelled) return;
        const map: Record<string, PlayerFitnessRecord> = {};
        for (const record of records) map[record.player_id] = record;
        setExistingRecords(map);
      })
      .catch(() => {
        if (!cancelled) setError("既存記録の取得に失敗しました");
      });
    return () => {
      cancelled = true;
    };
  }, [currentTeam, teamLoading, measuredAt]);

  // 既存記録・種目が変わったら入力値をプリフィルし直す
  // （その日・その種目の記録がある選手は既存値、ない選手は空欄）
  useEffect(() => {
    const prefilled: Record<string, string> = {};
    for (const [playerId, record] of Object.entries(existingRecords)) {
      const value = record[field];
      if (value != null) prefilled[playerId] = String(value);
    }
    setValues(prefilled);
  }, [existingRecords, field]);

  // 学年ごとのセクション（学年の高い順、学年未設定は最後）
  const gradeSections = useMemo(() => {
    const sections: { label: string; players: Player[] }[] = [];
    for (const player of players) {
      const label = player.grade != null ? `${player.grade}年生` : "学年未設定";
      const last = sections[sections.length - 1];
      if (last && last.label === label) {
        last.players.push(player);
      } else {
        sections.push({ label, players: [player] });
      }
    }
    return sections;
  }, [players]);

  const filledCount = useMemo(
    () => Object.values(values).filter((v) => v.trim() !== "").length,
    [values]
  );

  const handleSave = async () => {
    if (!currentTeam) return;
    setSaveError(null);

    const entries: { playerId: string; value: number }[] = [];
    for (const player of players) {
      const raw = values[player.id]?.trim();
      if (!raw) continue; // 空欄はスキップ（未測定扱い）
      const value = Number(raw);
      if (!isValidFitnessValue(fieldDef, value)) {
        setSaveError(
          `${player.name} の記録値が不正です（0より大きい${fieldDef.integer ? "整数" : "数値"}を入力してください）`
        );
        return;
      }
      entries.push({ playerId: player.id, value });
    }

    if (entries.length === 0) {
      setSaveError("1人以上の記録を入力してください");
      return;
    }

    setIsSaving(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.access_token) {
        throw new Error("ログインセッションが無効です");
      }

      const response = await fetch("/api/players/fitness/bulk", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          teamId: currentTeam.id,
          measuredAt,
          field,
          entries,
        }),
      });

      const data = (await response.json()) as {
        savedCount?: number;
        error?: string;
      };
      if (!response.ok) {
        throw new Error(data.error ?? "記録の保存に失敗しました");
      }

      // 完了トーストを表示してから記録一覧へ遷移
      setSavedToast(`${data.savedCount ?? entries.length}人の記録を保存しました`);
      setTimeout(() => router.push("/kids/fitness"), 1200);
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : "記録の保存に失敗しました"
      );
      setIsSaving(false);
    }
  };

  if (teamLoading || isLoading) return <Loading className="min-h-screen" />;
  if (!canInputMeasurements()) {
    return <ErrorDisplay message="権限がありません" />;
  }
  if (error) return <ErrorDisplay message={error} />;

  return (
    <div className="flex flex-col">
      {/* ヘッダー */}
      <div className="flex items-center gap-2 border-b border-gray-200 bg-white px-4 py-3">
        <Link
          href="/kids/fitness"
          className="flex h-10 w-10 items-center justify-center rounded-full"
          aria-label="体力測定に戻る"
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
        <h2 className="text-base font-bold text-gray-900">体力測定 一括入力</h2>
      </div>

      <div className="space-y-4 p-4 pb-28">
        {/* 日付・種目の選択 */}
        <Card>
          <CardContent className="space-y-3 p-4">
            <Input
              id="bulk-measured-at"
              label="測定日"
              type="date"
              value={measuredAt}
              onChange={(e) => setMeasuredAt(e.target.value)}
            />
            <Select
              id="bulk-field"
              label="種目"
              value={field}
              onChange={(e) => {
                if (isFitnessFieldKey(e.target.value)) setField(e.target.value);
              }}
              options={FITNESS_FIELDS.map((f) => ({
                value: f.key,
                label: `${f.label}（${f.unit}）`,
              }))}
            />
            <p className="text-xs text-gray-500">
              空欄の選手はスキップされます（未測定扱い）。既存の記録がある選手は値が表示され、上書き保存できます。
            </p>
          </CardContent>
        </Card>

        {/* 選手一覧（学年ごとのセクション） */}
        {players.length === 0 ? (
          <div className="py-12 text-center text-sm text-gray-400">
            選手が登録されていません
          </div>
        ) : (
          gradeSections.map((section) => (
            <div key={section.label}>
              <h3 className="mb-2 border-l-4 border-primary pl-2 text-sm font-bold text-gray-800">
                {section.label}
              </h3>
              <Card>
                <CardContent className="divide-y divide-gray-100 p-0">
                  {section.players.map((player) => (
                    <div
                      key={player.id}
                      className="flex items-center justify-between gap-3 px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium text-gray-900">
                          {player.name}
                          {player.number != null && (
                            <span className="ml-1 text-xs text-gray-400">
                              #{player.number}
                            </span>
                          )}
                        </div>
                        {player.name_kana && (
                          <div className="truncate text-[10px] text-gray-400">
                            {player.name_kana}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          inputMode={fieldDef.integer ? "numeric" : "decimal"}
                          step={fieldDef.step}
                          min={0}
                          placeholder={fieldDef.example}
                          aria-label={`${player.name} の${fieldDef.label}`}
                          value={values[player.id] ?? ""}
                          onChange={(e) =>
                            setValues((prev) => ({
                              ...prev,
                              [player.id]: e.target.value,
                            }))
                          }
                          className="h-11 w-24 rounded-lg border border-gray-300 px-2 text-right text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                        />
                        <span className="w-8 text-xs text-gray-500">
                          {fieldDef.unit}
                        </span>
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>
          ))
        )}

        {saveError && (
          <div className="rounded-lg bg-red-50 p-3 text-xs text-red-600" role="alert">
            {saveError}
          </div>
        )}
      </div>

      {/* 保存バー（画面下部固定） */}
      {players.length > 0 && (
        <div
          className="fixed bottom-16 left-0 right-0 z-20 border-t border-gray-200 bg-white/95 px-4 py-3 lg:bottom-0 lg:left-64"
          style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 12px)" }}
        >
          <div className="app-container flex items-center gap-3">
            <span className="shrink-0 text-xs text-gray-500">
              入力済み {filledCount} / {players.length}人
            </span>
            <Button
              className="flex-1"
              onClick={handleSave}
              disabled={isSaving || savedToast != null}
            >
              {isSaving ? "保存中..." : "一括保存"}
            </Button>
          </div>
        </div>
      )}

      {/* 完了トースト */}
      {savedToast && (
        <div
          role="status"
          className="fixed bottom-32 left-1/2 z-30 -translate-x-1/2 rounded-full bg-gray-900/90 px-4 py-2 text-sm text-white shadow-lg lg:bottom-20"
        >
          ✅ {savedToast}
        </div>
      )}
    </div>
  );
}
