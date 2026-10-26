"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import { cn } from "@/lib/utils/cn";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { usePermission } from "@/hooks/usePermission";
import { getAuthUser } from "@/lib/supabase/my-data";
import { getErrorMessage } from "@/lib/supabase/error-handler";
import {
  createTentativeEvents,
  getTentativeEventStarts,
} from "@/lib/supabase/queries/events";
import { sendNotification } from "@/lib/notifications/send";
import { sendPushNotification } from "@/lib/notifications/push";
import {
  buildJstTimestamp,
  formatDateInput,
  getJstParts,
  WEEKDAY_LABELS,
} from "@/lib/utils/datetime";
import { TENTATIVE_TITLE } from "@/lib/utils/event-types";
import {
  END_BEFORE_START_MESSAGE,
  isEndTimeBeforeStart,
} from "@/lib/utils/event-time";
import {
  buildTentativeSlots,
  getDaysInMonth,
  getWeekday,
  toggleWeekdayDays,
} from "@/lib/utils/tentative-events";

const INPUT_CLASS =
  "w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-green-500/20";

/** 表示月（年と 0 始まりの月） */
interface TargetMonth {
  year: number;
  monthIndex: number;
}

/** 月を n か月ずらす */
function shiftMonth(target: TargetMonth, n: number): TargetMonth {
  const d = new Date(target.year, target.monthIndex + n, 1);
  return { year: d.getFullYear(), monthIndex: d.getMonth() };
}

/** JST の今日（年・0 始まりの月・日） */
function getJstToday() {
  const { year, month, day } = getJstParts(new Date());
  return { year, monthIndex: month - 1, day };
}

/**
 * 仮予定の一括登録（1 か月分）
 *
 * 練習・練習試合・大会が確定する前に、保護者の参加可否だけを集めるための仮予定を、
 * 月カレンダーで選んだ日付分まとめて登録する（1 回の INSERT）。通知は日付ごとに送らず 1 回だけ送る。
 * 仮予定が既にある日・過去の日は選べない。権限はスケジュールの作成・編集と同じ（canCreateEvents）。
 */
export default function TentativeEventsNewPage() {
  const router = useRouter();
  const {
    currentTeam,
    currentMembership,
    isLoading: teamLoading,
  } = useCurrentTeam();
  const { canCreateEvents } = usePermission(
    currentMembership?.permission_group ?? null,
    currentMembership?.is_admin ?? false
  );

  const today = useMemo(() => getJstToday(), []);
  const thisMonth: TargetMonth = {
    year: today.year,
    monthIndex: today.monthIndex,
  };
  // 対象月（既定は翌月）
  const [target, setTarget] = useState<TargetMonth>(() =>
    shiftMonth(getJstToday(), 1)
  );
  const [selectedDays, setSelectedDays] = useState<Set<number>>(
    () => new Set()
  );
  // 仮予定が登録済みの日（選べない）
  const [registeredDays, setRegisteredDays] = useState<Set<number>>(
    () => new Set()
  );
  const [isLoadingDays, setIsLoadingDays] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // 登録済みの日の取得をやり直すためのキー（読み込みエラーの再試行）
  const [reloadKey, setReloadKey] = useState(0);

  const [title, setTitle] = useState(TENTATIVE_TITLE);
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [description, setDescription] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const { year, monthIndex } = target;
  const daysInMonth = getDaysInMonth(year, monthIndex);
  const firstWeekday = getWeekday(year, monthIndex, 1);
  const isThisMonth =
    year === thisMonth.year && monthIndex === thisMonth.monthIndex;

  /** 対象月の仮予定が登録済みの日を取得する */
  const fetchRegisteredDays = useCallback(async (): Promise<Set<number>> => {
    if (!currentTeam) return new Set();
    const next = shiftMonth({ year, monthIndex }, 1);
    const starts = await getTentativeEventStarts(
      currentTeam.id,
      buildJstTimestamp(formatDateInput(year, monthIndex, 1), "00:00"),
      buildJstTimestamp(formatDateInput(next.year, next.monthIndex, 1), "00:00")
    );
    return new Set(starts.map((s) => getJstParts(s).day));
  }, [currentTeam, year, monthIndex]);

  useEffect(() => {
    if (teamLoading || !currentTeam) return;
    let cancelled = false;
    setIsLoadingDays(true);
    setLoadError(null);
    fetchRegisteredDays()
      .then((days) => {
        if (!cancelled) setRegisteredDays(days);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(getErrorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setIsLoadingDays(false);
      });
    return () => {
      cancelled = true;
    };
  }, [teamLoading, currentTeam, fetchRegisteredDays, reloadKey]);

  // 選べる日（登録済み・過去の日を除く）
  const selectableDays = useMemo(() => {
    const days = new Set<number>();
    for (let d = 1; d <= daysInMonth; d++) {
      if (registeredDays.has(d)) continue;
      if (isThisMonth && d < today.day) continue;
      days.add(d);
    }
    return days;
  }, [daysInMonth, registeredDays, isThisMonth, today.day]);

  // 曜日ごとの日付（曜日の一括選択用）
  const daysByWeekday = useMemo(() => {
    const result: number[][] = [[], [], [], [], [], [], []];
    for (let d = 1; d <= daysInMonth; d++) {
      result[getWeekday(year, monthIndex, d)].push(d);
    }
    return result;
  }, [year, monthIndex, daysInMonth]);

  const changeMonth = (n: number) => {
    setTarget((prev) => shiftMonth(prev, n));
    setSelectedDays(new Set());
    setSubmitError(null);
  };

  const toggleDay = (day: number) => {
    if (!selectableDays.has(day)) return;
    setSelectedDays((prev) => {
      const next = new Set(prev);
      if (next.has(day)) next.delete(day);
      else next.add(day);
      return next;
    });
  };

  const toggleWeekday = (weekday: number) => {
    setSelectedDays((prev) =>
      toggleWeekdayDays(prev, daysByWeekday[weekday], selectableDays)
    );
  };

  const handleSubmit = async () => {
    if (!currentTeam || !title.trim() || selectedDays.size === 0) return;
    setSubmitError(null);
    if (!startTime && endTime) {
      setSubmitError("終了時刻を入れる場合は開始時刻も入力してください");
      return;
    }
    if (startTime && endTime && isEndTimeBeforeStart(startTime, endTime)) {
      setSubmitError(END_BEFORE_START_MESSAGE);
      return;
    }

    setIsSubmitting(true);
    try {
      const user = await getAuthUser();
      if (!user) throw new Error("ログインが必要です");

      // 画面を開いている間にほかの人が登録した日と重ならないよう、登録済みの日を確認し直す
      const latestRegistered = await fetchRegisteredDays();
      const duplicated = [...selectedDays].filter((d) =>
        latestRegistered.has(d)
      );
      if (duplicated.length > 0) {
        setRegisteredDays(latestRegistered);
        setSelectedDays(
          new Set([...selectedDays].filter((d) => !latestRegistered.has(d)))
        );
        setSubmitError(
          `${duplicated
            .sort((a, b) => a - b)
            .map((d) => `${monthIndex + 1}/${d}`)
            .join(
              "、"
            )} は既に仮予定が登録されたため、選択を外しました。確認してもう一度登録してください`
        );
        setIsSubmitting(false);
        return;
      }

      const slots = buildTentativeSlots({
        year,
        monthIndex,
        days: selectedDays,
        startTime,
        endTime,
      });
      const created = await createTentativeEvents({
        team_id: currentTeam.id,
        title: title.trim(),
        description: description.trim() || undefined,
        created_by: user.id,
        slots,
      });

      // 通知は日付ごとに送らず 1 回だけ送る（LINE + アプリ内通知・Web Push。非同期・失敗許容）
      const month = monthIndex + 1;
      const calendarLink = `/calendar?year=${year}&month=${month}`;
      const notificationTitle = `${month}月の仮予定が登録されました（${created.length}件）`;
      void sendNotification({
        team_id: currentTeam.id,
        notification_type: "event",
        title: notificationTitle,
        message_body: "参加できるかどうかを回答してください",
        link: calendarLink,
        meta: {
          author_name: user.displayName ?? "",
          event_title: notificationTitle,
        },
      });
      void sendPushNotification({
        teamId: currentTeam.id,
        title: "📅 仮予定が登録されました",
        body: `${month}月の仮予定（${created.length}件）。参加できるかどうかを回答してください`,
        url: calendarLink,
        tag: `tentative-${year}-${month}`,
        notificationType: "event",
      });

      router.push(calendarLink);
    } catch (err) {
      setSubmitError(getErrorMessage(err));
      setIsSubmitting(false);
    }
  };

  if (teamLoading) {
    return <Loading text="読み込み中..." />;
  }

  if (!currentTeam) {
    return (
      <ErrorDisplay title="チーム未選択" message="チームを選択してください。" />
    );
  }

  if (!canCreateEvents()) {
    return <ErrorDisplay message="権限がありません" />;
  }

  const canGoPrev =
    year > thisMonth.year ||
    (year === thisMonth.year && monthIndex > thisMonth.monthIndex);

  return (
    <div className="space-y-4 p-4">
      <Link
        href={`/calendar?year=${year}&month=${monthIndex + 1}`}
        className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700"
      >
        <svg
          className="h-4 w-4"
          fill="none"
          viewBox="0 0 24 24"
          strokeWidth={2}
          stroke="currentColor"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M15.75 19.5 8.25 12l7.5-7.5"
          />
        </svg>
        カレンダーに戻る
      </Link>

      <div>
        <h1 className="text-lg font-bold text-gray-900">仮予定を一括登録</h1>
        <p className="mt-1 text-sm text-gray-600">
          練習・練習試合・大会が決まる前に、保護者の参加できる人数を集めるための予定です。確定したら予定の詳細から「練習」「練習試合」「大会」に確定できます（回答はそのまま引き継がれます）。
        </p>
      </div>

      <Card>
        <CardContent className="space-y-4 pt-4">
          {/* 対象月 */}
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => changeMonth(-1)}
              disabled={!canGoPrev || isSubmitting}
              aria-label="前の月へ"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center p-2 text-gray-600 disabled:opacity-30"
            >
              <svg
                className="h-5 w-5"
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={2}
                stroke="currentColor"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M15.75 19.5 8.25 12l7.5-7.5"
                />
              </svg>
            </button>
            <h2 className="text-base font-bold text-gray-900">
              {year}年{monthIndex + 1}月
            </h2>
            <button
              type="button"
              onClick={() => changeMonth(1)}
              disabled={isSubmitting}
              aria-label="次の月へ"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center p-2 text-gray-600 disabled:opacity-30"
            >
              <svg
                className="h-5 w-5"
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={2}
                stroke="currentColor"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="m8.25 4.5 7.5 7.5-7.5 7.5"
                />
              </svg>
            </button>
          </div>

          {/* 曜日の一括選択（その曜日の選べる日をまとめて ON / OFF） */}
          <div>
            <p className="mb-2 text-xs font-medium text-gray-600">
              曜日でまとめて選択
            </p>
            <div
              role="group"
              aria-label="曜日でまとめて選択"
              className="grid grid-cols-7 gap-1"
            >
              {WEEKDAY_LABELS.map((label, weekday) => {
                const targets = daysByWeekday[weekday].filter((d) =>
                  selectableDays.has(d)
                );
                const allSelected =
                  targets.length > 0 &&
                  targets.every((d) => selectedDays.has(d));
                return (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={allSelected}
                    aria-label={`毎週${label}曜日`}
                    disabled={
                      targets.length === 0 || isLoadingDays || isSubmitting
                    }
                    onClick={() => toggleWeekday(weekday)}
                    className={cn(
                      "flex min-h-[44px] items-center justify-center rounded-lg text-xs font-medium transition-colors disabled:opacity-40",
                      allSelected
                        ? "bg-amber-500 text-white"
                        : "bg-gray-100 text-gray-700",
                      !allSelected && weekday === 0 && "text-red-600",
                      !allSelected && weekday === 6 && "text-blue-600"
                    )}
                  >
                    毎{label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 月カレンダー（タップで ON / OFF。仮予定が登録済みの日・過去の日は選べない） */}
          {loadError ? (
            <ErrorDisplay
              message={loadError}
              onRetry={() => setReloadKey((k) => k + 1)}
            />
          ) : isLoadingDays ? (
            <Loading text="登録済みの仮予定を確認中..." />
          ) : (
            <div>
              <div className="grid grid-cols-7 text-center">
                {WEEKDAY_LABELS.map((label, i) => (
                  <div
                    key={label}
                    className={cn(
                      "py-1 text-xs font-medium",
                      i === 0
                        ? "text-red-500"
                        : i === 6
                          ? "text-blue-500"
                          : "text-gray-500"
                    )}
                  >
                    {label}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1">
                {Array.from({ length: firstWeekday }).map((_, i) => (
                  <div key={`empty-${i}`} />
                ))}
                {Array.from({ length: daysInMonth }).map((_, i) => {
                  const day = i + 1;
                  const registered = registeredDays.has(day);
                  const selectable = selectableDays.has(day);
                  const selected = selectedDays.has(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      aria-pressed={selected}
                      aria-label={`${monthIndex + 1}月${day}日${registered ? "（仮予定登録済み）" : ""}`}
                      disabled={!selectable || isSubmitting}
                      onClick={() => toggleDay(day)}
                      className={cn(
                        "flex min-h-[44px] flex-col items-center justify-center rounded-lg text-sm font-medium transition-colors",
                        selected
                          ? "bg-amber-500 text-white"
                          : selectable
                            ? "bg-white text-gray-800 ring-1 ring-gray-200 hover:bg-amber-50"
                            : "cursor-not-allowed bg-gray-100 text-gray-400"
                      )}
                    >
                      {day}
                      {registered && (
                        <span className="text-[9px] leading-none">登録済</span>
                      )}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-xs text-gray-500">
                選択中: {selectedDays.size}日
                （グレーの日は仮予定が登録済み、または過去の日のため選べません）
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 共通の内容 */}
      <Card>
        <CardContent className="space-y-4 pt-4">
          <div>
            <label
              htmlFor="tentative-title"
              className="mb-1 block text-sm font-medium text-gray-700"
            >
              タイトル
            </label>
            <input
              id="tentative-title"
              className={INPUT_CLASS}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="tentative-start-time"
                  className="mb-1 block text-sm font-medium text-gray-700"
                >
                  開始時刻（任意）
                </label>
                <input
                  id="tentative-start-time"
                  type="time"
                  className={INPUT_CLASS}
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                />
              </div>
              <div>
                <label
                  htmlFor="tentative-end-time"
                  className="mb-1 block text-sm font-medium text-gray-700"
                >
                  終了時刻（任意）
                </label>
                <input
                  id="tentative-end-time"
                  type="time"
                  className={INPUT_CLASS}
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              </div>
            </div>
            <p className="mt-1 text-xs text-gray-500">
              時刻を入れない場合は終日の予定になります（終了時刻だけ空欄なら終了「未定」）
            </p>
          </div>

          <div>
            <label
              htmlFor="tentative-description"
              className="mb-1 block text-sm font-medium text-gray-700"
            >
              備考（任意）
            </label>
            <textarea
              id="tentative-description"
              className={INPUT_CLASS}
              rows={3}
              placeholder="例: 練習試合の相手を調整中です。参加できるか回答をお願いします"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          {submitError && (
            <p role="alert" className="text-sm text-red-600">
              {submitError}
            </p>
          )}

          <Button
            className="w-full"
            onClick={handleSubmit}
            disabled={
              isSubmitting ||
              isLoadingDays ||
              !title.trim() ||
              selectedDays.size === 0
            }
          >
            {isSubmitting
              ? "登録中..."
              : `${selectedDays.size}件の仮予定を登録`}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
