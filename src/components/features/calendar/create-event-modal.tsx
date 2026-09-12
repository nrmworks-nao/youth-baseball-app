"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";
import { createEvent } from "@/lib/supabase/queries/events";
import { supabase } from "@/lib/supabase/client";
import { getErrorMessage } from "@/lib/supabase/error-handler";
import { sendNotification } from "@/lib/notifications/send";
import { sendPushNotification } from "@/lib/notifications/push";
import { buildRRule } from "@/lib/utils/recurrence";
import type { RecurrenceType, RecurrenceEndType } from "@/lib/utils/recurrence";
import {
  buildJstTimestamp,
  formatDateInput,
  formatJstTime,
  getJstParts,
  WEEKDAY_LABELS,
} from "@/lib/utils/datetime";
import {
  DAY_OFF_TITLE,
  EVENT_TYPE_OPTIONS,
  isDayOff,
} from "@/lib/utils/event-types";
import type { Event, EventType } from "@/types";

/** 複製時の既定日付: 複製元の翌週同曜日（JST） */
function nextWeekSameDay(startAt: string): string {
  const { year, month, day } = getJstParts(startAt);
  const next = new Date(year, month - 1, day + 7);
  return formatDateInput(next.getFullYear(), next.getMonth(), next.getDate());
}

/**
 * イベント作成モーダル
 *
 * カレンダーページ（新規・日付セル）とイベント詳細ページ（複製）で共用する。
 * duplicateFrom を渡すと、日付以外の内容（タイトル・種別・場所・時間・
 * 集合情報・持ち物・メモ）をプリセットし、日付は翌週同曜日を既定にする。
 * 繰り返し設定と出欠締切は日付に紐づく設定のため複製しない。
 */
export function CreateEventModal({
  teamId,
  initialDate = "",
  duplicateFrom,
  onClose,
  onCreated,
}: {
  teamId: string;
  /** カレンダーの日付セルから開いた場合の初期日付（YYYY-MM-DD） */
  initialDate?: string;
  /** 複製元イベント。指定時は内容をプリセットする */
  duplicateFrom?: Event;
  onClose: () => void;
  /** 作成成功時に呼ばれる。作成した予定の日付（YYYY-MM-DD）を渡す */
  onCreated: (createdDate: string) => void;
}) {
  const [title, setTitle] = useState(duplicateFrom?.title ?? "");
  const [eventType, setEventType] = useState<EventType>(
    duplicateFrom?.event_type ?? "practice"
  );
  const [date, setDate] = useState(() => {
    if (initialDate) return initialDate;
    if (duplicateFrom) return nextWeekSameDay(duplicateFrom.start_at);
    return "";
  });
  const [startTime, setStartTime] = useState(
    duplicateFrom ? formatJstTime(duplicateFrom.start_at) : "09:00"
  );
  const [endTime, setEndTime] = useState(
    duplicateFrom
      ? formatJstTime(duplicateFrom.end_at ?? duplicateFrom.start_at)
      : "12:00"
  );
  const [location, setLocation] = useState(duplicateFrom?.location ?? "");
  const [description, setDescription] = useState(duplicateFrom?.description ?? "");

  // 集合情報
  const [meetingTime, setMeetingTime] = useState(
    duplicateFrom?.meeting_time ? formatJstTime(duplicateFrom.meeting_time) : ""
  );
  const [meetingPlace, setMeetingPlace] = useState(
    duplicateFrom?.meeting_place ?? ""
  );
  const [itemsToBring, setItemsToBring] = useState(
    duplicateFrom?.items_to_bring ?? ""
  );
  const [rsvpDeadlineDate, setRsvpDeadlineDate] = useState("");
  const [rsvpDeadlineTime, setRsvpDeadlineTime] = useState("18:00");

  // 繰り返し設定（複製時もコピーしない: 複製は単発の予定として作る）
  const [recurrenceType, setRecurrenceType] = useState<RecurrenceType>("none");
  const [recurrenceDays, setRecurrenceDays] = useState<number[]>([]);
  const [recurrenceEndType, setRecurrenceEndType] = useState<RecurrenceEndType>("count");
  const [recurrenceCount, setRecurrenceCount] = useState(10);
  const [recurrenceUntil, setRecurrenceUntil] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // 「練習なし」はタイトル固定・時間帯なしの終日イベントとして扱う
  const dayOff = isDayOff(eventType);
  // 終日トグルの手動設定分。「練習なし」は種別側で常に終日になるため、
  // ここには手動で ON にした値のみ持ち、種別を戻した時に手動設定へ復帰させる
  const [allDayManual, setAllDayManual] = useState(
    duplicateFrom
      ? duplicateFrom.is_all_day && !isDayOff(duplicateFrom.event_type)
      : false
  );
  const allDay = dayOff || allDayManual;

  const handleAllDayToggle = () => {
    const next = !allDayManual;
    setAllDayManual(next);
    // 終日を解除した時、終日由来の 00:00 のままだと時間帯として不自然なため既定値に戻す
    if (!next && startTime === "00:00" && endTime === "00:00") {
      setStartTime("09:00");
      setEndTime("12:00");
    }
  };
  // 「練習なし」に切り替える前のタイトルを保持し、他種別に戻したら復元する
  const [titleBeforeDayOff, setTitleBeforeDayOff] = useState(
    duplicateFrom && isDayOff(duplicateFrom.event_type) ? "" : duplicateFrom?.title ?? ""
  );

  const handleEventTypeChange = (next: EventType) => {
    if (isDayOff(next) && !dayOff) {
      setTitleBeforeDayOff(title);
      setTitle(DAY_OFF_TITLE);
    } else if (!isDayOff(next) && dayOff) {
      setTitle(titleBeforeDayOff);
      // 練習なし由来の 00:00 のままだと時間帯として不自然なため既定値に戻す
      if (startTime === "00:00" && endTime === "00:00") {
        setStartTime("09:00");
        setEndTime("12:00");
      }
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
      // 終日（練習なし含む）は 00:00 JST で登録する
      const startAt = buildJstTimestamp(date, allDay ? "00:00" : startTime);
      const endAt = buildJstTimestamp(date, allDay ? "00:00" : endTime);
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
        is_all_day: allDay,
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
          : allDay
            ? `${date} 終日${location.trim() ? ` 場所: ${location.trim()}` : ""}`
            : `${date} ${startTime}〜${endTime} ${location.trim() ? `場所: ${location.trim()}` : ""}`,
        link: `/calendar/${created.id}`,
        meta: { author_name: user.user_metadata?.display_name ?? "", event_title: title.trim() },
      });

      // Web Push 通知（非同期・失敗許容。作成者本人には送られない）
      void sendPushNotification({
        teamId,
        title: "📅 新しいイベント",
        body: title.trim(),
        url: `/calendar/${created.id}`,
        tag: `event-${created.id}`,
        notificationType: "event",
      });

      onCreated(date);
    } catch (err) {
      setSubmitError(getErrorMessage(err));
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center">
      <div className="w-full max-w-lg overflow-y-auto max-h-[90vh] rounded-t-2xl bg-white p-6 sm:rounded-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold text-gray-900">
            {duplicateFrom ? "イベントを複製" : "イベント作成"}
          </h2>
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
          {duplicateFrom && (
            <p className="rounded-lg bg-green-50 p-2 text-xs text-green-800">
              「{duplicateFrom.title}」の内容をコピーしました。日付を確認して作成してください。
            </p>
          )}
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

          {/* 終日トグル（「練習なし」は常に終日のため切り替え不可） */}
          <div>
            <div className="flex min-h-[44px] items-center justify-between">
              <label htmlFor="event-all-day" className="text-sm font-medium text-gray-700">
                終日
              </label>
              <button
                id="event-all-day"
                type="button"
                role="switch"
                aria-checked={allDay}
                disabled={dayOff}
                onClick={handleAllDayToggle}
                className={cn(
                  "relative h-6 w-11 rounded-full transition-colors",
                  allDay ? "bg-green-600" : "bg-gray-300",
                  dayOff && "cursor-not-allowed opacity-50"
                )}
              >
                <span
                  className={cn(
                    "absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform",
                    allDay && "translate-x-5"
                  )}
                />
              </button>
            </div>
            {dayOff && (
              <p className="text-xs text-gray-500">
                「{DAY_OFF_TITLE}」は常に終日として登録されます
              </p>
            )}
          </div>

          {/* 終日（練習なし含む）は時間帯を入力させない */}
          {!allDay && (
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
