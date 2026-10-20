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
import { getAuthUser } from "@/lib/supabase/my-data";
import {
  getCalendarData,
  getMyChildren,
  toCalendarData,
  type EventAttendanceCounts,
} from "@/lib/supabase/queries/events";
import { getErrorMessage } from "@/lib/supabase/error-handler";
import { expandRecurringEvents } from "@/lib/utils/recurrence";
import {
  formatDateInput,
  formatJstDateShort,
  formatJstTime,
  getJstParts,
  getJstStartOfToday,
  WEEKDAY_LABELS,
} from "@/lib/utils/datetime";
import { EVENT_TYPE_COLORS, isDayOff, isTentative } from "@/lib/utils/event-types";
import { CreateEventModal } from "@/components/features/calendar/create-event-modal";
import { EventTypeBadge } from "@/components/features/calendar/event-type-badge";
import { MapNameLink } from "@/components/features/calendar/map-name-link";
import { formatEventTimeRange } from "@/lib/utils/event-time";
import type { Event } from "@/types";

type ViewMode = "month" | "list";

/** 表示フィルタ（すべて / 自分が参加する予定 / 子供が参加する予定） */
type CalendarFilter = "all" | "mine" | "children";

const CALENDAR_FILTERS: readonly CalendarFilter[] = ["all", "mine", "children"];

const CALENDAR_FILTER_LABELS: Record<CalendarFilter, string> = {
  all: "すべて",
  mine: "自分",
  children: "子供",
};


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

/**
 * 過去のイベントか（JST 基準で「昨日以前」のみ過去扱い）
 * 今日のイベントは開始時刻を過ぎていてもグレー表示にしない
 */
function isPastEvent(startAt: string) {
  return new Date(startAt) < getJstStartOfToday();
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
  // リスト表示で過去の予定を表示するか（デフォルト非表示）
  const [showPastEvents, setShowPastEvents] = useState(false);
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
  const [attendanceCounts, setAttendanceCounts] = useState<Record<string, EventAttendanceCounts>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // 表示フィルタ（すべて / 自分 / 子供）
  const [calendarFilter, setCalendarFilter] = useState<CalendarFilter>("all");
  // 参加人数に「父」の人数（「参加」と回答した保護者のうち user_children.relationship = '父' の人。
  // 監督・コーチも含む。イベント詳細・参加者一覧と同じ数え方〔event-attendance-summary.ts〕の値）を表示するか
  const [showFatherCount, setShowFatherCount] = useState(false);
  // 自分が「参加」回答したイベント ID / 自分の子供が「参加」のイベント ID（いずれも親イベントの ID）
  const [myEventIds, setMyEventIds] = useState<Set<string>>(() => new Set());
  const [childrenEventIds, setChildrenEventIds] = useState<Set<string>>(() => new Set());
  // 自分に子供（選手）が紐づいているか（「子供」フィルタの空状態メッセージの出し分け用）
  const [hasChildren, setHasChildren] = useState(false);

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  const fetchEvents = useCallback(async () => {
    if (!currentTeam) return;
    setIsLoading(true);
    setError(null);
    try {
      const user = await getAuthUser();
      if (!user) throw new Error("ログインが必要です");

      // 予定一覧・「参加」の出欠・父の続柄は get_calendar_data の 1 回で取得する
      // （自分の子供は my-data の共有キャッシュ。取得済みなら問い合わせない）
      const [calendarSource, children] = await Promise.all([
        getCalendarData(currentTeam.id),
        getMyChildren(user.id, currentTeam.id),
      ]);
      const childPlayerIds = children
        .map((c) => c.player_id)
        .filter((id): id is string => id !== null);
      setHasChildren(childPlayerIds.length > 0);

      // 参加人数（部員・保護者・父）と、表示フィルタ用の「参加」イベント ID（以前と同じ集計）
      const {
        events: data,
        counts,
        myEventIds: mine,
        childrenEventIds: ofChildren,
      } = toCalendarData(calendarSource, user.id, childPlayerIds);
      setEvents(data);
      setAttendanceCounts(counts);
      setMyEventIds(mine);
      setChildrenEventIds(ofChildren);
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

  // 表示フィルタを適用（月表示・リスト表示で共通）。
  // 繰り返しイベントの occurrence は parent_event_id に元イベントの ID を持ち、
  // 出欠回答は元イベントの ID で保存されるため、親の ID で照合する
  const isFilterActive = calendarFilter !== "all";
  const filteredMonthEvents = isFilterActive
    ? monthEvents.filter((e) => {
        const baseId = e.parent_event_id ?? e.id;
        return calendarFilter === "mine"
          ? myEventIds.has(baseId)
          : childrenEventIds.has(baseId);
      })
    : monthEvents;

  // フィルタ適用後に 0 件のときの空状態メッセージ（フィルタなし・該当ありは null）
  const filterEmptyMessage =
    !isFilterActive || filteredMonthEvents.length > 0
      ? null
      : calendarFilter === "children" && !hasChildren
        ? "お子さんが登録されていないため、表示できる予定はありません"
        : calendarFilter === "mine"
          ? "この月に自分が参加する予定はありません"
          : "この月に子供が参加する予定はありません";

  // リスト表示用: 過去の予定を非表示にする場合は今日以降のみ
  const listEvents = showPastEvents
    ? filteredMonthEvents
    : filteredMonthEvents.filter((e) => !isPastEvent(e.start_at));

  const getEventsForDay = (day: number) => {
    return filteredMonthEvents.filter((e) => getJstParts(e.start_at).day === day);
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
          <div className="flex items-center gap-2">
            <Link
              href="/calendar/tentative/new"
              className="inline-flex items-center rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-medium text-amber-800 transition-colors hover:bg-amber-100"
            >
              仮予定を一括登録
            </Link>
            <Button size="sm" onClick={() => openCreateModal()}>
              + 新規
            </Button>
          </div>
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

      {/* 表示フィルタ（すべて / 自分 / 子供）と父の人数の表示切替。月表示・リスト表示で共通。
          画面幅が足りない場合は切替ボタンだけが次の行（右寄せ）に折り返す */}
      <div className="flex flex-wrap items-center gap-2 bg-white px-4 pb-2">
        <div role="group" aria-label="表示する予定の絞り込み" className="flex gap-2">
          {CALENDAR_FILTERS.map((filter) => (
            <button
              key={filter}
              type="button"
              aria-pressed={calendarFilter === filter}
              onClick={() => setCalendarFilter(filter)}
              className={cn(
                "flex-shrink-0 whitespace-nowrap rounded-full px-3 py-2.5 text-xs font-medium transition-colors",
                calendarFilter === filter
                  ? "bg-green-600 text-white"
                  : "bg-gray-100 text-gray-600"
              )}
            >
              {CALENDAR_FILTER_LABELS[filter]}
            </button>
          ))}
        </div>
        {/* 参加人数に「父」の人数を加える切替（タップ領域はフィルタのピルと同じ高さ 36px） */}
        <button
          type="button"
          aria-pressed={showFatherCount}
          onClick={() => setShowFatherCount((prev) => !prev)}
          className={cn(
            "ml-auto flex-shrink-0 whitespace-nowrap rounded-full px-3 py-2.5 text-xs font-medium transition-colors",
            showFatherCount ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-600"
          )}
        >
          <span aria-hidden="true">👨</span> 父の人数
        </button>
      </div>

      {/* 過去の予定トグル（リスト表示のみ） */}
      {viewMode === "list" && (
        <div className="bg-white px-4 pb-2">
          <label className="flex min-h-[44px] items-center gap-2 text-sm text-gray-600">
            <input
              type="checkbox"
              checked={showPastEvents}
              onChange={() => setShowPastEvents(!showPastEvents)}
              className="h-4 w-4 rounded"
            />
            過去の予定を表示
          </label>
        </div>
      )}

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
                      className="absolute inset-0 z-0 cursor-pointer rounded transition-colors hover:bg-primary/10 active:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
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
                    const tentative = isTentative(event.event_type);
                    return (
                      <Link
                        key={event.id}
                        href={`/calendar/${baseId}`}
                        className={cn(
                          "relative mt-0.5 block rounded px-1 text-[10px] leading-4 lg:mt-1 lg:px-1.5 lg:text-xs lg:leading-5",
                          past ? "bg-gray-100 text-gray-400" : `${colors.bg} ${colors.text}`,
                          // 練習なしは破線枠で「予定が入っていない日」であることを補強する
                          dayOff && "border border-dashed border-gray-300",
                          // 仮予定は琥珀色の破線枠で「まだ確定していない予定」であることを補強する
                          tentative && "border border-dashed border-amber-400",
                          idx >= 2 && "hidden lg:block"
                        )}
                      >
                        <span className="block truncate">
                          {isRecurring && <span className="mr-0.5 opacity-70">↺</span>}
                          {/* 仮予定はタイトルの前に「仮」を付ける（セル内に種別バッジがないため） */}
                          {tentative && (
                            <span className="mr-0.5 rounded bg-amber-500 px-0.5 font-bold text-white">仮</span>
                          )}
                          {event.title}
                        </span>
                        {!dayOff && !tentative && counts && counts.players > 0 && (
                          <span className="block leading-4 opacity-75 lg:leading-5">部員{counts.players}</span>
                        )}
                        {!dayOff && counts && counts.parents > 0 && (
                          <span className="block leading-4 opacity-75 lg:leading-5">保護者{counts.parents}</span>
                        )}
                        {/* 父の人数は切替ボタンと同じ青の太字バッジで強調する（白抜きのため過去の予定のグレー表示でも読める） */}
                        {showFatherCount && !dayOff && counts && counts.fathers > 0 && (
                          <span className="block leading-4 lg:leading-5">
                            <span className="whitespace-nowrap rounded bg-blue-600 px-1 font-bold text-white">
                              父{counts.fathers}
                            </span>
                          </span>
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
          {filterEmptyMessage && (
            <p className="py-4 text-center text-sm text-gray-400">{filterEmptyMessage}</p>
          )}
        </div>
      )}

      {/* リスト表示 */}
      {viewMode === "list" && (
        <div className="space-y-2 p-4">
          {filterEmptyMessage ? (
            <p className="py-8 text-center text-sm text-gray-400">{filterEmptyMessage}</p>
          ) : filteredMonthEvents.length === 0 ? (
            <p className="py-8 text-center text-sm text-gray-400">予定はありません</p>
          ) : listEvents.length === 0 ? (
            <p className="py-8 text-center text-sm text-gray-400">
              今後の予定はありません。
              <button
                type="button"
                onClick={() => setShowPastEvents(true)}
                className="ml-1 text-blue-500 underline"
              >
                過去の予定を表示
              </button>
            </p>
          ) : (
            listEvents.map((event) => {
              const colors = EVENT_TYPE_COLORS[event.event_type] || EVENT_TYPE_COLORS.other;
              const past = isPastEvent(event.start_at);
              const baseId = event.parent_event_id ?? event.id;
              const counts = attendanceCounts[baseId];
              const isRecurring = !!event.recurrence_rule || !!event.parent_event_id;
              const dayOff = isDayOff(event.event_type);
              // 集合場所名のリンク行を出すときの名称（集合時間と集合場所があり、練習なしでない）。
              // 場所名の行と両方出るときは、境目で当たり判定が重ならないよう互いに広げない
              const meetingPlaceLinkName =
                !dayOff && event.meeting_time && event.meeting_place ? event.meeting_place : null;
              // 終日イベント（練習なし含む）は 00:00 を表示しない
              const allDay = dayOff || event.is_all_day;
              return (
                // カード全体は予定詳細へのリンク（タイトルのリンクを after でカード全体に広げる）。
                // 場所名・集合場所名の地図リンクはその上に重ねる（<a> の入れ子を避けるため）
                <Card
                  key={event.id}
                  className={cn("relative p-3 transition-colors hover:bg-gray-50", past && "opacity-50")}
                >
                  <div className="flex items-start gap-3">
                    <div className={cn("mt-0.5 h-2 w-2 flex-shrink-0 rounded-full", colors.dot)} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <EventTypeBadge type={event.event_type} />
                        {/* min-h-0! / min-w-0!: globals.css の a { min-height: 44px; min-width: 44px }（@layer の外）を
                            打ち消す。flex の子のリンクは block 扱いになり、そのままだと題名の行が 44px の高さになる。
                            詳細を開く当たり判定は after でカード全体に広げているため狭くならない */}
                        <Link
                          href={`/calendar/${baseId}`}
                          className="min-h-0! min-w-0! truncate text-sm font-medium text-gray-900 after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-green-500"
                        >
                          {isRecurring && <span className="mr-0.5 text-gray-400">↺</span>}
                          {event.title}
                        </Link>
                      </div>
                      <p className="mt-1 text-xs text-gray-500">
                        {formatDateFull(event.start_at)}
                        {/* 練習なしは従来どおり日付のみ、それ以外の終日イベントは「終日」を表示 */}
                        {!dayOff && allDay && " 終日"}
                        {!allDay && ` ${formatEventTimeRange(event.start_at, event.end_at)}`}
                      </p>
                      {/* 場所名・集合場所名は地図を開くリンク（カード全体を覆う詳細リンクの上に重ねる） */}
                      {event.location && (
                        <MapNameLink
                          name={event.location}
                          mapUrl={event.location_map_url}
                          eventTitle={event.title}
                          kind="location"
                          extendBottom={!meetingPlaceLinkName}
                        />
                      )}
                      {!dayOff && event.meeting_time && (
                        meetingPlaceLinkName ? (
                          <MapNameLink
                            name={meetingPlaceLinkName}
                            mapUrl={event.meeting_place_map_url}
                            eventTitle={event.title}
                            kind="meeting"
                            extendTop={!event.location}
                            prefix={`集合 ${formatTime(event.meeting_time)} / `}
                          />
                        ) : (
                          <p className="text-xs text-gray-400">
                            集合 {formatTime(event.meeting_time)}
                          </p>
                        )
                      )}
                      {!dayOff && counts && (counts.players > 0 || counts.parents > 0) && (
                        <p className="mt-0.5 text-xs text-gray-500">
                          {/* 仮予定は保護者の参加可否だけを集めるため部員の人数を出さない */}
                          {counts.players > 0 && !isTentative(event.event_type) && <span>部員{counts.players}</span>}
                          {counts.parents > 0 && <span className="ml-1">保護者{counts.parents}</span>}
                          {showFatherCount && counts.fathers > 0 && (
                            <span className="ml-1 whitespace-nowrap rounded bg-blue-600 px-1 font-bold text-white">
                              父{counts.fathers}
                            </span>
                          )}
                        </p>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })
          )}
        </div>
      )}

      {/* イベント作成モーダル */}
      {showCreateModal && currentTeam && (
        <CreateEventModal
          teamId={currentTeam.id}
          teamName={currentTeam.name}
          initialDate={createInitialDate}
          onClose={() => setShowCreateModal(false)}
          onCreated={handleEventCreated}
        />
      )}
    </div>
  );
}

