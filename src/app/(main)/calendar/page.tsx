"use client";

import { useState, useEffect, useCallback, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import { cn } from "@/lib/utils/cn";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { usePermission } from "@/hooks/usePermission";
import { getEvents, createEvent, getEventAttendanceCounts } from "@/lib/supabase/queries/events";
import { supabase } from "@/lib/supabase/client";
import { getErrorMessage } from "@/lib/supabase/error-handler";
import { sendNotification } from "@/lib/notifications/send";
import { expandRecurringEvents, buildRRule } from "@/lib/utils/recurrence";
import type { RecurrenceType, RecurrenceEndType } from "@/lib/utils/recurrence";
import {
  buildJstTimestamp,
  formatDateInput,
  formatJstDateShort,
  formatJstTime,
  getJstParts,
  WEEKDAY_LABELS,
} from "@/lib/utils/datetime";
import {
  DAY_OFF_TITLE,
  EVENT_TYPE_COLORS,
  EVENT_TYPE_LABELS,
  EVENT_TYPE_OPTIONS,
  isDayOff,
} from "@/lib/utils/event-types";
import type { Event, EventType } from "@/types";

type ViewMode = "month" | "list";


function formatTime(dateStr: string) {
  return formatJstTime(dateStr);
}

function formatDateFull(dateStr: string) {
  return formatJstDateShort(dateStr);
}

function getDaysInMonth(year: number, month: number) {
  return new Date(year, month + 1, 0).getDate();
}

function getFirstDayOfMonth(year: number, month: number) {
  return new Date(year, month, 1).getDay();
}

function isPastEvent(startAt: string) {
  return new Date(startAt) < new Date();
}


function EventTypeBadge({ type }: { type: string }) {
  const label = EVENT_TYPE_LABELS[type] || "その他";
  const colors = EVENT_TYPE_COLORS[type] || EVENT_TYPE_COLORS.other;
  return (
    <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-medium", colors.bg, colors.text)}>
      {label}
    </span>
  );
}

/**
 * URL クエリ（?year=2026&month=9）から表示月を復元する。
 * 不正値・範囲外は null を返し、呼び出し側で今月にフォールバックする。
 */
function parseMonthFromQuery(
  yearStr: string | null,
  monthStr: string | null
): Date | null {
  if (!yearStr || !monthStr) return null;
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!Number.isInteger(year) || !Number.isInteger(month)) return null;
  if (year < 2000 || year > 2100 || month < 1 || month > 12) return null;
  return new Date(year, month - 1, 1);
}

export default function CalendarPage() {
  // useSearchParams を使うため Suspense 境界で包む（Next.js のビルド要件）
  return (
    <Suspense fallback={<Loading text="カレンダーを読み込み中..." />}>
      <CalendarPageInner />
    </Suspense>
  );
}

function CalendarPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { currentTeam, currentMembership, isLoading: teamLoading } = useCurrentTeam();
  const { canCreateEvent } = usePermission(currentMembership?.permission_group ?? null, currentMembership?.is_admin ?? false);

  const [viewMode, setViewMode] = useState<ViewMode>("month");
  // 表示中の年月（JST 基準。日付部分は使わないため常に 1 日）。
  // イベント詳細から戻った時に月を維持できるよう、URL クエリ（?year=&month=）を優先して復元する
  const [currentDate, setCurrentDate] = useState(() => {
    const fromQuery = parseMonthFromQuery(
      searchParams.get("year"),
      searchParams.get("month")
    );
    if (fromQuery) return fromQuery;
    const { year, month } = getJstParts(new Date());
    return new Date(year, month - 1, 1);
  });
  const [showCreateModal, setShowCreateModal] = useState(false);
  // 日付セルクリック時に作成モーダルへ渡す初期日付（YYYY-MM-DD）。「+新規」からは空文字
  const [createInitialDate, setCreateInitialDate] = useState("");
  const [events, setEvents] = useState<Event[]>([]);
  const [attendanceCounts, setAttendanceCounts] = useState<Record<string, { players: number; parents: number }>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  const fetchEvents = useCallback(async () => {
    if (!currentTeam) return;
    setIsLoading(true);
    setError(null);
    try {
      const data = await getEvents(currentTeam.id);
      setEvents(data);
      // 参加人数を一括取得
      if (data.length > 0) {
        const counts = await getEventAttendanceCounts(data.map((e) => e.id));
        setAttendanceCounts(counts);
      }
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setIsLoading(false);
    }
  }, [currentTeam]);

  useEffect(() => {
    if (!teamLoading && currentTeam) {
      fetchEvents();
    }
  }, [teamLoading, currentTeam, fetchEvents]);

  /**
   * 月を切り替え、URL クエリにも反映する（履歴は積まず replace）。
   * イベント詳細へ遷移してブラウザバックで戻った時や、詳細の
   * 「カレンダーに戻る」リンク経由でも表示月が維持される。
   */
  const changeMonth = (nextMonthDate: Date) => {
    setCurrentDate(nextMonthDate);
    router.replace(
      `/calendar?year=${nextMonthDate.getFullYear()}&month=${nextMonthDate.getMonth() + 1}`,
      { scroll: false }
    );
  };
  const prevMonth = () => changeMonth(new Date(year, month - 1, 1));
  const nextMonth = () => changeMonth(new Date(year, month + 1, 1));

  const daysInMonth = getDaysInMonth(year, month);
  const firstDay = getFirstDayOfMonth(year, month);

  // 繰り返しイベントを展開して表示月のイベントを抽出
  const rangeStart = new Date(year, month - 1, 1);
  const rangeEnd = new Date(year, month + 2, 0);
  const expandedEvents = expandRecurringEvents(events, rangeStart, rangeEnd);

  const monthEvents = expandedEvents.filter((e) => {
    const { year: eventYear, month: eventMonth } = getJstParts(e.start_at);
    return eventYear === year && eventMonth === month + 1;
  });

  const getEventsForDay = (day: number) => {
    return monthEvents.filter((e) => getJstParts(e.start_at).day === day);
  };

  const openCreateModal = (initialDate = "") => {
    setCreateInitialDate(initialDate);
    setShowCreateModal(true);
  };

  const handleDayClick = (day: number) => {
    openCreateModal(formatDateInput(year, month, day));
  };

  const handleEventCreated = () => {
    setShowCreateModal(false);
    fetchEvents();
  };

  const canCreate = canCreateEvent();

  if (teamLoading || isLoading) {
    return <Loading text="カレンダーを読み込み中..." />;
  }

  if (error) {
    return <ErrorDisplay message={error} onRetry={fetchEvents} />;
  }

  if (!currentTeam) {
    return <ErrorDisplay title="チーム未選択" message="チームを選択してください。" />;
  }

  return (
    <div className="flex flex-col">
      {/* ビュー切り替え + 新規作成 */}
      <div className="flex items-center justify-between border-b border-gray-200 bg-white px-4 py-2">
        <div className="flex rounded-lg bg-gray-100 p-0.5">
          {(["month", "list"] as ViewMode[]).map((mode) => (
            <button
              key={mode}
              className={cn(
                "min-h-[44px] rounded-md px-3 py-1 text-xs font-medium transition-colors",
                viewMode === mode
                  ? "bg-white text-gray-900 shadow-sm"
                  : "text-gray-500"
              )}
              onClick={() => setViewMode(mode)}
            >
              {mode === "month" ? "月" : "リスト"}
            </button>
          ))}
        </div>
        {canCreate && (
          <Button size="sm" onClick={() => openCreateModal()}>
            + 新規
          </Button>
        )}
      </div>

      {/* 月ナビゲーション */}
      <div className="flex items-center justify-between bg-white px-4 py-3">
        <button
          onClick={prevMonth}
          aria-label="前の月へ"
          className="flex min-h-[44px] min-w-[44px] items-center justify-center p-2 text-gray-600"
        >
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
          </svg>
        </button>
        <h2 className="text-base font-bold text-gray-900 lg:text-lg">
          {year}年{month + 1}月
        </h2>
        <button
          onClick={nextMonth}
          aria-label="次の月へ"
          className="flex min-h-[44px] min-w-[44px] items-center justify-center p-2 text-gray-600"
        >
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
          </svg>
        </button>
      </div>

      {/* 月表示 */}
      {viewMode === "month" && (
        <div className="bg-white px-2 pb-4 lg:px-4 lg:pb-6">
          <div className="grid grid-cols-7 text-center">
            {WEEKDAY_LABELS.map((day, i) => (
              <div
                key={day}
                className={cn(
                  "py-2 text-xs font-medium lg:py-3 lg:text-sm",
                  i === 0 ? "text-red-500" : i === 6 ? "text-blue-500" : "text-gray-500"
                )}
              >
                {day}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {Array.from({ length: firstDay }).map((_, i) => (
              <div key={`empty-${i}`} className="min-h-[80px] p-1 lg:min-h-[120px] lg:p-2" />
            ))}
            {Array.from({ length: daysInMonth }).map((_, i) => {
              const day = i + 1;
              const dayEvents = getEventsForDay(day);
              const dayOfWeek = (firstDay + i) % 7;
              return (
                <div key={day} className="relative min-h-[80px] border-t border-gray-100 p-1 lg:min-h-[120px] lg:p-2">
                  {/* セル全体を新規作成のタップ領域にする（イベント名リンクのみ詳細へ遷移） */}
                  {canCreate && (
                    <button
                      type="button"
                      onClick={() => handleDayClick(day)}
                      aria-label={`${month + 1}月${day}日の予定を作成`}
                      className="absolute inset-0 z-0 cursor-pointer rounded transition-colors hover:bg-green-50 active:bg-green-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-green-500"
                    />
                  )}
                  <div
                    className={cn(
                      "pointer-events-none relative text-xs font-medium lg:text-sm",
                      dayOfWeek === 0 ? "text-red-500" : dayOfWeek === 6 ? "text-blue-500" : "text-gray-700"
                    )}
                  >
                    {day}
                  </div>
                  {dayEvents.slice(0, 4).map((event, idx) => {
                    const colors = EVENT_TYPE_COLORS[event.event_type] || EVENT_TYPE_COLORS.other;
                    const past = isPastEvent(event.start_at);
                    const baseId = event.parent_event_id ?? event.id;
                    const counts = attendanceCounts[baseId];
                    const isRecurring = !!event.recurrence_rule || !!event.parent_event_id;
                    const dayOff = isDayOff(event.event_type);
                    return (
                      <Link
                        key={event.id}
                        href={`/calendar/${baseId}`}
                        className={cn(
                          "relative mt-0.5 block rounded px-1 text-[10px] leading-4 lg:mt-1 lg:px-1.5 lg:text-xs lg:leading-5",
                          past ? "bg-gray-100 text-gray-400" : `${colors.bg} ${colors.text}`,
                          // 練習なしは破線枠で「予定が入っていない日」であることを補強する
                          dayOff && "border border-dashed border-gray-300",
                          idx >= 2 && "hidden lg:block"
                        )}
                      >
                        <span className="block truncate">
                          {isRecurring && <span className="mr-0.5 opacity-70">↺</span>}
                          {event.title}
                        </span>
                        {!dayOff && counts && counts.players > 0 && (
                          <span className="block leading-4 opacity-75 lg:leading-5">部員{counts.players}</span>
                        )}
                        {!dayOff && counts && counts.parents > 0 && (
                          <span className="block leading-4 opacity-75 lg:leading-5">保護者{counts.parents}</span>
                        )}
                      </Link>
                    );
                  })}
                  {dayEvents.length > 2 && (
                    <p className="pointer-events-none relative text-[10px] text-gray-400 lg:hidden">
                      +{dayEvents.length - 2}
                    </p>
                  )}
                  {dayEvents.length > 4 && (
                    <p className="pointer-events-none relative hidden text-xs text-gray-400 lg:block">
                      +{dayEvents.length - 4}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* リスト表示 */}
      {viewMode === "list" && (
        <div className="space-y-2 p-4">
          {monthEvents.length === 0 ? (
            <p className="py-8 text-center text-sm text-gray-400">予定はありません</p>
          ) : (
            monthEvents.map((event) => {
              const colors = EVENT_TYPE_COLORS[event.event_type] || EVENT_TYPE_COLORS.other;
              const past = isPastEvent(event.start_at);
              const baseId = event.parent_event_id ?? event.id;
              const counts = attendanceCounts[baseId];
              const isRecurring = !!event.recurrence_rule || !!event.parent_event_id;
              const dayOff = isDayOff(event.event_type);
              return (
                <Link key={event.id} href={`/calendar/${baseId}`}>
                  <Card className={cn("p-3 transition-colors hover:bg-gray-50", past && "opacity-50")}>
                    <div className="flex items-start gap-3">
                      <div className={cn("mt-0.5 h-2 w-2 flex-shrink-0 rounded-full", colors.dot)} />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <EventTypeBadge type={event.event_type} />
                          <span className="truncate text-sm font-medium text-gray-900">
                            {isRecurring && <span className="mr-0.5 text-gray-400">↺</span>}
                            {event.title}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-gray-500">
                          {formatDateFull(event.start_at)}
                          {/* 練習なしは終日扱いのため 00:00 を表示しない */}
                          {!dayOff && ` ${formatTime(event.start_at)}`}
                          {!dayOff && event.end_at && ` - ${formatTime(event.end_at)}`}
                        </p>
                        {event.location && (
                          <p className="text-xs text-gray-400">{event.location}</p>
                        )}
                        {!dayOff && event.meeting_time && (
                          <p className="text-xs text-gray-400">
                            集合 {formatTime(event.meeting_time)}
                            {event.meeting_place && ` / ${event.meeting_place}`}
                          </p>
                        )}
                        {!dayOff && counts && (counts.players > 0 || counts.parents > 0) && (
                          <p className="mt-0.5 text-xs text-gray-500">
                            {counts.players > 0 && <span>部員{counts.players}</span>}
                            {counts.parents > 0 && <span className="ml-1">保護者{counts.parents}</span>}
                          </p>
                        )}
                      </div>
                    </div>
                  </Card>
                </Link>
              );
            })
          )}
        </div>
      )}

      {/* イベント作成モーダル */}
      {showCreateModal && currentTeam && (
        <CreateEventModal
          teamId={currentTeam.id}
          initialDate={createInitialDate}
          onClose={() => setShowCreateModal(false)}
          onCreated={handleEventCreated}
        />
      )}
    </div>
  );
}

function CreateEventModal({
  teamId,
  initialDate = "",
  onClose,
  onCreated,
}: {
  teamId: string;
  /** カレンダーの日付セルから開いた場合の初期日付（YYYY-MM-DD） */
  initialDate?: string;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [title, setTitle] = useState("");
  const [eventType, setEventType] = useState<EventType>("practice");
  const [date, setDate] = useState(initialDate);
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("12:00");
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");

  // 集合情報
  const [meetingTime, setMeetingTime] = useState("");
  const [meetingPlace, setMeetingPlace] = useState("");
  const [itemsToBring, setItemsToBring] = useState("");
  const [rsvpDeadlineDate, setRsvpDeadlineDate] = useState("");
  const [rsvpDeadlineTime, setRsvpDeadlineTime] = useState("18:00");

  // 繰り返し設定
  const [recurrenceType, setRecurrenceType] = useState<RecurrenceType>("none");
  const [recurrenceDays, setRecurrenceDays] = useState<number[]>([]);
  const [recurrenceEndType, setRecurrenceEndType] = useState<RecurrenceEndType>("count");
  const [recurrenceCount, setRecurrenceCount] = useState(10);
  const [recurrenceUntil, setRecurrenceUntil] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // 「練習なし」はタイトル固定・時間帯なしの終日イベントとして扱う
  const dayOff = isDayOff(eventType);
  // 「練習なし」に切り替える前のタイトルを保持し、他種別に戻したら復元する
  const [titleBeforeDayOff, setTitleBeforeDayOff] = useState("");

  const handleEventTypeChange = (next: EventType) => {
    if (isDayOff(next) && !dayOff) {
      setTitleBeforeDayOff(title);
      setTitle(DAY_OFF_TITLE);
    } else if (!isDayOff(next) && dayOff) {
      setTitle(titleBeforeDayOff);
    }
    setEventType(next);
  };

  const toggleRecurrenceDay = (day: number) => {
    setRecurrenceDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const handleSubmit = async () => {
    if (!title.trim() || !date) return;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("ログインが必要です");

      // JST として解釈させる（オフセットなしだと DB 側で UTC 扱いになり +9 時間ずれる）
      // 練習なしは終日イベントとして 00:00 JST で登録する
      const startAt = buildJstTimestamp(date, dayOff ? "00:00" : startTime);
      const endAt = buildJstTimestamp(date, dayOff ? "00:00" : endTime);
      const rrule = buildRRule({
        recurrenceType,
        recurrenceDays,
        recurrenceEndType,
        recurrenceCount,
        recurrenceUntil,
      });

      const created = await createEvent({
        team_id: teamId,
        title: title.trim(),
        event_type: eventType,
        description: description.trim() || undefined,
        location: location.trim() || undefined,
        start_at: startAt,
        end_at: endAt,
        is_all_day: dayOff,
        created_by: user.id,
        meeting_time: !dayOff && meetingTime ? buildJstTimestamp(date, meetingTime) : undefined,
        meeting_place: dayOff ? undefined : meetingPlace.trim() || undefined,
        items_to_bring: dayOff ? undefined : itemsToBring.trim() || undefined,
        rsvp_deadline:
          !dayOff && rsvpDeadlineDate
            ? buildJstTimestamp(rsvpDeadlineDate, rsvpDeadlineTime)
            : undefined,
        recurrence_rule: rrule,
      });

      // LINE通知 + アプリ内通知（非同期・失敗許容）
      // 通知タップでイベント詳細に直接遷移させる（詳細の「戻る」はその予定の月を指す）
      void sendNotification({
        team_id: teamId,
        notification_type: "event",
        title: `新しい予定: ${title.trim()}`,
        message_body: dayOff
          ? `${date} ${DAY_OFF_TITLE}${location.trim() ? ` 場所: ${location.trim()}` : ""}`
          : `${date} ${startTime}〜${endTime} ${location.trim() ? `場所: ${location.trim()}` : ""}`,
        link: `/calendar/${created.id}`,
        meta: { author_name: user.user_metadata?.display_name ?? "", event_title: title.trim() },
      });

      onCreated();
    } catch (err) {
      setSubmitError(getErrorMessage(err));
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center">
      <div className="w-full max-w-lg overflow-y-auto max-h-[90vh] rounded-t-2xl bg-white p-6 sm:rounded-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold text-gray-900">イベント作成</h2>
          <button
            onClick={onClose}
            aria-label="閉じる"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full p-2 text-gray-400 hover:text-gray-600"
          >
            <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700">タイトル</label>
            <input
              className={cn(
                "w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-green-500/20",
                dayOff && "bg-gray-100 text-gray-500"
              )}
              placeholder="例: 通常練習"
              value={title}
              disabled={dayOff}
              onChange={(e) => setTitle(e.target.value)}
            />
            {dayOff && (
              <p className="mt-1 text-xs text-gray-500">
                「{DAY_OFF_TITLE}」はタイトルを変更できません
              </p>
            )}
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700">種別</label>
            <div className="flex flex-wrap gap-2">
              {EVENT_TYPE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={eventType === opt.value}
                  className={cn(
                    "min-h-[44px] rounded-lg px-4 py-2 text-sm font-medium transition-colors",
                    eventType === opt.value
                      ? "bg-green-600 text-white"
                      : "bg-gray-100 text-gray-600"
                  )}
                  onClick={() => handleEventTypeChange(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700">日付</label>
            <input
              type="date"
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-green-500/20"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>

          {/* 練習なしは終日扱いのため時間帯を入力させない */}
          {!dayOff && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">開始時間</label>
                <input
                  type="time"
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-green-500/20"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">終了時間</label>
                <input
                  type="time"
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-green-500/20"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700">場所</label>
            <input
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-green-500/20"
              placeholder="例: 中央公園グラウンド"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
            />
          </div>

          {/* 集合情報（練習なしでは不要なので非表示） */}
          {!dayOff && (
          <div className="border-t border-gray-100 pt-4">
            <p className="mb-3 text-sm font-semibold text-gray-700">集合情報（任意）</p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-600">集合時間</label>
                <input
                  type="time"
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-green-500/20"
                  value={meetingTime}
                  onChange={(e) => setMeetingTime(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-600">集合場所</label>
                <input
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-green-500/20"
                  placeholder="例: 東門駐車場"
                  value={meetingPlace}
                  onChange={(e) => setMeetingPlace(e.target.value)}
                />
              </div>
            </div>
            <div className="mt-3">
              <label className="mb-1 block text-xs font-medium text-gray-600">持ち物</label>
              <input
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-green-500/20"
                placeholder="例: グローブ、バット、お弁当"
                value={itemsToBring}
                onChange={(e) => setItemsToBring(e.target.value)}
              />
            </div>
            <div className="mt-3">
              <label className="mb-1 block text-xs font-medium text-gray-600">出欠締切</label>
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="date"
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-green-500/20"
                  value={rsvpDeadlineDate}
                  onChange={(e) => setRsvpDeadlineDate(e.target.value)}
                />
                <input
                  type="time"
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-green-500/20"
                  value={rsvpDeadlineTime}
                  onChange={(e) => setRsvpDeadlineTime(e.target.value)}
                />
              </div>
            </div>
          </div>
          )}

          {/* 繰り返し設定（練習なしでも「毎週日曜は練習なし」等で使うため常に表示） */}
          <div className="border-t border-gray-100 pt-4">
            <p className="mb-3 text-sm font-semibold text-gray-700">繰り返し設定</p>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-600">繰り返し</label>
              <select
                className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-green-500/20"
                value={recurrenceType}
                onChange={(e) => setRecurrenceType(e.target.value as RecurrenceType)}
              >
                <option value="none">なし</option>
                <option value="weekly">毎週</option>
                <option value="biweekly">隔週</option>
                <option value="monthly">毎月</option>
              </select>
            </div>

            {(recurrenceType === "weekly" || recurrenceType === "biweekly") && (
              <div className="mt-3">
                <label className="mb-2 block text-xs font-medium text-gray-600">曜日</label>
                <div className="grid grid-cols-7 gap-1">
                  {WEEKDAY_LABELS.map((label, idx) => (
                    <button
                      key={idx}
                      type="button"
                      className={cn(
                        "flex h-10 w-10 items-center justify-center rounded-full text-sm font-medium transition-colors",
                        recurrenceDays.includes(idx)
                          ? "bg-green-600 text-white"
                          : "bg-gray-100 text-gray-600"
                      )}
                      onClick={() => toggleRecurrenceDay(idx)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {recurrenceType !== "none" && (
              <div className="mt-3 space-y-2">
                <label className="block text-xs font-medium text-gray-600">終了</label>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="recurrenceEndCreate"
                      value="count"
                      checked={recurrenceEndType === "count"}
                      onChange={() => setRecurrenceEndType("count")}
                      className="h-4 w-4"
                    />
                    <span className="text-sm text-gray-700">回数指定</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="recurrenceEndCreate"
                      value="until"
                      checked={recurrenceEndType === "until"}
                      onChange={() => setRecurrenceEndType("until")}
                      className="h-4 w-4"
                    />
                    <span className="text-sm text-gray-700">終了日指定</span>
                  </label>
                </div>
                {recurrenceEndType === "count" && (
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min="1"
                      max="52"
                      className="w-20 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-green-500/20"
                      value={recurrenceCount}
                      onChange={(e) => setRecurrenceCount(Number(e.target.value))}
                    />
                    <span className="text-sm text-gray-700">回</span>
                  </div>
                )}
                {recurrenceEndType === "until" && (
                  <input
                    type="date"
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-green-500/20"
                    value={recurrenceUntil}
                    onChange={(e) => setRecurrenceUntil(e.target.value)}
                  />
                )}
              </div>
            )}
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700">メモ（任意）</label>
            <textarea
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-green-500/20"
              rows={2}
              placeholder="補足事項があれば入力"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          {submitError && (
            <p className="text-sm text-red-600">{submitError}</p>
          )}

          <div className="flex gap-3">
            <Button variant="outline" className="flex-1" onClick={onClose}>
              キャンセル
            </Button>
            <Button
              className="flex-1"
              onClick={handleSubmit}
              disabled={!title.trim() || !date || isSubmitting}
            >
              {isSubmitting ? "作成中..." : "作成"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
