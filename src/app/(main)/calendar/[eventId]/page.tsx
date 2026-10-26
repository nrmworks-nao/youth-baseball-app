"use client";

import { useState, useEffect, useCallback } from "react";
import { sendNotification } from "@/lib/notifications/send";
import { sendPushNotification } from "@/lib/notifications/push";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import { cn } from "@/lib/utils/cn";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { usePermission } from "@/hooks/usePermission";
import {
  updateEvent,
  confirmTentativeEvent,
  deleteEvent,
  uploadEventAttachment,
  deleteEventAttachment,
} from "@/lib/supabase/queries/events";
import { getEventDetail, invalidateEventDetail } from "@/lib/supabase/queries/event-detail";
import type { EventAttendanceSummary } from "@/lib/utils/event-attendance-summary";
import { getAuthUser } from "@/lib/supabase/my-data";
import { getErrorMessage } from "@/lib/supabase/error-handler";
import { parseRRule, buildRRule } from "@/lib/utils/recurrence";
import type { RecurrenceType, RecurrenceEndType } from "@/lib/utils/recurrence";
import {
  buildJstTimestamp,
  formatJstDateInput,
  formatJstDateLong,
  formatJstTime,
  getJstParts,
  WEEKDAY_LABELS,
} from "@/lib/utils/datetime";
import {
  DAY_OFF_TITLE,
  EVENT_TYPE_LABELS,
  EVENT_TYPE_OPTIONS,
  TENTATIVE_CONFIRM_OPTIONS,
  TENTATIVE_TITLE,
  getTentativeConfirmLabel,
  isDayOff,
  isRoleEvent,
  isTentative,
  usesSupportRoles,
  usesUmpireRoles,
} from "@/lib/utils/event-types";
import {
  END_BEFORE_START_MESSAGE,
  formatEventTimeRange,
  isEndTimeBeforeStart,
} from "@/lib/utils/event-time";
import { validateEventMapUrls } from "@/lib/utils/map-link";
import { CreateEventModal } from "@/components/features/calendar/create-event-modal";
import { EventTypeBadge } from "@/components/features/calendar/event-type-badge";
import { MapLinkIcon } from "@/components/features/calendar/map-link-icon";
import { MapUrlField } from "@/components/features/calendar/map-url-field";
import { ImageLightbox } from "@/components/ui/image-lightbox";
import { LineShareDialog } from "@/components/features/share/line-share-dialog";
import { formatEventShareText, getEventShareChanges } from "@/lib/line/share";
import type { Event, EventAttachment, EventType } from "@/types";

function formatDateOnly(dateStr: string) {
  return formatJstDateLong(dateStr);
}

function formatTimeOnly(dateStr: string) {
  return formatJstTime(dateStr);
}


function formatRRuleLabel(rruleStr: string): string {
  const parsed = parseRRule(rruleStr);
  if (!parsed) return rruleStr;
  const typeLabel =
    parsed.type === "weekly" ? "毎週" :
    parsed.type === "biweekly" ? "隔週" : "毎月";
  if (parsed.type !== "monthly" && parsed.days.length > 0) {
    const dayLabels = parsed.days.map((d) => WEEKDAY_LABELS[d]).join("・");
    return `${typeLabel}${dayLabels}曜日`;
  }
  return typeLabel;
}

function EditEventModal({
  event,
  teamName,
  attachments,
  onAttachmentsChange,
  confirmAs,
  onClose,
  onUpdated,
}: {
  event: Event;
  /** LINE 共有本文の先頭に載せるチーム名 */
  teamName: string;
  /** 添付画像一覧（親の state。追加・削除は即時反映する） */
  attachments: EventAttachment[];
  onAttachmentsChange: (attachments: EventAttachment[]) => void;
  /**
   * 仮予定を確定するときの種別（練習 / 練習試合 / 大会 = 公式戦）。指定時は種別をこの種別に固定し、
   * 保存で仮予定の行を確定する（出欠はそのまま引き継ぐ）。通知はイベント作成時と同じものを送る
   */
  confirmAs?: EventType;
  onClose: () => void;
  onUpdated: () => void;
}) {
  // 仮予定のまま編集する（種別は仮予定に固定し、確定は詳細画面の確定ボタンから行う）
  const tentativeEdit = !confirmAs && isTentative(event.event_type);
  // 終日の仮予定を確定するときは、時間帯の入力から始める（練習・練習試合・大会は時間があるのが普通のため）
  const startFromTimes = !!confirmAs && event.is_all_day;
  // フォームの初期値は JST の壁時計で復元する
  // 既定タイトル「仮予定」のまま確定するときは、確定ボタンの呼び名（練習 / 練習試合 / 大会）を初期値にする
  const [title, setTitle] = useState(
    confirmAs && event.title === TENTATIVE_TITLE ? getTentativeConfirmLabel(confirmAs) : event.title
  );
  const [eventType, setEventType] = useState<EventType>(confirmAs ?? event.event_type);
  const [date, setDate] = useState(formatJstDateInput(event.start_at));
  const [startTime, setStartTime] = useState(
    startFromTimes ? "09:00" : formatJstTime(event.start_at)
  );
  const [endTime, setEndTime] = useState(
    startFromTimes ? "12:00" : formatJstTime(event.end_at ?? event.start_at)
  );
  // 終了時間「未定」（end_at = NULL）の予定は未定の状態で開く（終日・練習なしは対象外）
  const [endUndecided, setEndUndecided] = useState(
    event.end_at === null && !event.is_all_day && !isDayOff(event.event_type)
  );
  const [location, setLocation] = useState(event.location || "");
  const [locationMapUrl, setLocationMapUrl] = useState(event.location_map_url ?? "");
  const [locationMapUrlError, setLocationMapUrlError] = useState<string | null>(null);
  const [description, setDescription] = useState(event.description || "");

  // 集合情報
  const [meetingTime, setMeetingTime] = useState(
    event.meeting_time ? formatTimeOnly(event.meeting_time) : ""
  );
  const [meetingPlace, setMeetingPlace] = useState(event.meeting_place || "");
  const [meetingPlaceMapUrl, setMeetingPlaceMapUrl] = useState(event.meeting_place_map_url ?? "");
  const [meetingPlaceMapUrlError, setMeetingPlaceMapUrlError] = useState<string | null>(null);
  const [itemsToBring, setItemsToBring] = useState(event.items_to_bring || "");

  // 繰り返し設定（初期値をRRULEから復元）
  const [recurrenceType, setRecurrenceType] = useState<RecurrenceType>(() => {
    if (!event.recurrence_rule) return "none";
    const parsed = parseRRule(event.recurrence_rule);
    return parsed?.type ?? "none";
  });
  const [recurrenceDays, setRecurrenceDays] = useState<number[]>(() => {
    if (!event.recurrence_rule) return [];
    const parsed = parseRRule(event.recurrence_rule);
    return parsed?.days ?? [];
  });
  const [recurrenceEndType, setRecurrenceEndType] = useState<RecurrenceEndType>(() => {
    if (!event.recurrence_rule) return "count";
    const parsed = parseRRule(event.recurrence_rule);
    return parsed?.endType ?? "count";
  });
  const [recurrenceCount, setRecurrenceCount] = useState(() => {
    if (!event.recurrence_rule) return 10;
    const parsed = parseRRule(event.recurrence_rule);
    return parsed?.count ?? 10;
  });
  const [recurrenceUntil, setRecurrenceUntil] = useState(() => {
    if (!event.recurrence_rule) return "";
    const parsed = parseRRule(event.recurrence_rule);
    return parsed?.until ?? "";
  });

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // 更新完了後の LINE 共有本文（null = 非表示。閉じたら onUpdated を呼ぶ）
  const [shareText, setShareText] = useState<string | null>(null);

  // 添付画像（選択したらすぐアップロードし、削除も即時反映する）
  const [isUploading, setIsUploading] = useState(false);
  const [deletingAttachmentId, setDeletingAttachmentId] = useState<string | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);

  const handleAttachmentUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    // e.target.files はライブな FileList のため、value をリセットする前に配列へコピーする
    // （先にリセットすると FileList が空になり、選択したファイルが失われる）
    const files = Array.from(e.target.files ?? []);
    // 同じファイルを再選択しても onChange が発火するよう値をリセットする
    e.target.value = "";
    if (files.length === 0) return;

    setIsUploading(true);
    setAttachmentError(null);
    try {
      const user = await getAuthUser();
      if (!user) throw new Error("ログインが必要です");

      let next = attachments;
      for (const file of files) {
        const uploaded = await uploadEventAttachment(
          file,
          event.id,
          event.team_id,
          user.id,
          next.length
        );
        next = [...next, uploaded];
        onAttachmentsChange(next);
      }
    } catch (err) {
      setAttachmentError(getErrorMessage(err));
    } finally {
      setIsUploading(false);
    }
  };

  const handleAttachmentDelete = async (attachment: EventAttachment) => {
    setDeletingAttachmentId(attachment.id);
    setAttachmentError(null);
    try {
      await deleteEventAttachment(attachment.id, attachment.image_url);
      onAttachmentsChange(attachments.filter((a) => a.id !== attachment.id));
    } catch (err) {
      setAttachmentError(getErrorMessage(err));
    } finally {
      setDeletingAttachmentId(null);
    }
  };

  // 「練習なし」はタイトル固定・時間帯なしの終日イベントとして扱う
  const dayOff = isDayOff(eventType);
  // 仮予定（確定時を含む）は 1 日ごとの予定のため繰り返し設定を出さない
  const showRecurrence = !confirmAs && !tentativeEdit;
  // 終日トグルの手動設定分。「練習なし」は種別側で常に終日になるため、
  // ここには手動 ON 分のみ持ち、種別を戻した時に手動設定へ復帰させる。
  // 既存の終日イベント（is_all_day = true、練習なし以外）はトグル ON で開く
  const [allDayManual, setAllDayManual] = useState(
    event.is_all_day && !isDayOff(event.event_type) && !startFromTimes
  );
  const allDay = dayOff || allDayManual;
  // 「練習なし」に切り替える前のタイトルを保持し、他種別に戻したら復元する
  const [titleBeforeDayOff, setTitleBeforeDayOff] = useState(
    isDayOff(event.event_type) ? "" : event.title
  );

  const handleAllDayToggle = () => {
    const next = !allDayManual;
    setAllDayManual(next);
    // 終日を解除した時、終日由来の 00:00 のままだと時間帯として不自然なため既定値に戻す
    if (!next && startTime === "00:00" && endTime === "00:00") {
      setStartTime("09:00");
      setEndTime("12:00");
    }
  };

  const handleEventTypeChange = (next: EventType) => {
    if (isDayOff(next) && !dayOff) {
      setTitleBeforeDayOff(title);
      setTitle(DAY_OFF_TITLE);
    } else if (!isDayOff(next) && dayOff) {
      setTitle(titleBeforeDayOff);
      // 練習なしとして保存された 00:00 のままだと時間帯として不自然なため既定値に戻す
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
    setSubmitError(null);

    // 入力チェック（保存前）
    // 終了が開始より前はエラー（同時刻は許可。終日・練習なし・未定はチェックしない）
    if (!allDay && !endUndecided && isEndTimeBeforeStart(startTime, endTime)) {
      setSubmitError(END_BEFORE_START_MESSAGE);
      return;
    }
    const mapUrls = validateEventMapUrls({
      location,
      locationMapUrl,
      meetingPlace,
      meetingPlaceMapUrl,
      includeMeetingPlace: !dayOff,
    });
    if (!mapUrls.ok) {
      setLocationMapUrlError(mapUrls.locationMapUrlError);
      setMeetingPlaceMapUrlError(mapUrls.meetingPlaceMapUrlError);
      setSubmitError("地図リンクを確認してください");
      return;
    }
    setLocationMapUrlError(null);
    setMeetingPlaceMapUrlError(null);

    setIsSubmitting(true);
    try {
      // JST として解釈させる（オフセットなしだと DB 側で UTC 扱いになり +9 時間ずれる）
      // 終日（練習なし含む）は 00:00 JST で登録する。終了「未定」は end_at = NULL
      const startAt = buildJstTimestamp(date, allDay ? "00:00" : startTime);
      const endAt = allDay
        ? buildJstTimestamp(date, "00:00")
        : endUndecided
          ? null
          : buildJstTimestamp(date, endTime);
      // 仮予定（確定時を含む）は 1 日ごとの予定のため繰り返しを持たない
      const rrule = showRecurrence
        ? buildRRule({
            recurrenceType,
            recurrenceDays,
            recurrenceEndType,
            recurrenceCount,
            recurrenceUntil,
          })
        : undefined;

      const fields = {
        title: title.trim(),
        event_type: eventType,
        // 空欄（空白のみを含む）は null を送って DB の値を消す（undefined だと列が更新されない）
        description: description.trim() || null,
        location: location.trim() || null,
        location_map_url: mapUrls.locationMapUrl,
        start_at: startAt,
        end_at: endAt,
        is_all_day: allDay,
        meeting_time: !dayOff && meetingTime ? buildJstTimestamp(date, meetingTime) : null,
        meeting_place: dayOff ? null : meetingPlace.trim() || null,
        meeting_place_map_url: mapUrls.meetingPlaceMapUrl,
        items_to_bring: dayOff ? null : itemsToBring.trim() || null,
        recurrence_rule: rrule ?? null,
      };

      if (confirmAs) {
        // 仮予定の確定: 同じ行の種別と入力項目を更新する（出欠の行には触れない）
        const confirmed = await confirmTentativeEvent(event.id, fields);
        const user = await getAuthUser();
        const place = location.trim();

        // 通知はイベント作成時と同じ（LINE通知 + アプリ内通知・Web Push。非同期・失敗許容）
        void sendNotification({
          team_id: event.team_id,
          notification_type: "event",
          title: `新しい予定: ${title.trim()}`,
          message_body: allDay
            ? `${date} 終日${place ? ` 場所: ${place}` : ""}`
            : `${date} ${formatEventTimeRange(startAt, endAt)} ${place ? `場所: ${place}` : ""}`,
          link: `/calendar/${event.id}`,
          meta: { author_name: user?.displayName ?? "", event_title: title.trim() },
        });
        void sendPushNotification({
          teamId: event.team_id,
          title: "📅 新しいイベント",
          body: title.trim(),
          url: `/calendar/${event.id}`,
          tag: `event-${event.id}`,
          notificationType: "event",
        });

        // 作成時と同じ形式の LINE 共有を案内する（閉じたら完了扱い）
        setShareText(
          formatEventShareText({
            mode: "create",
            teamName,
            eventId: event.id,
            title: confirmed.title,
            event: confirmed,
          })
        );
        return;
      }

      const updated = await updateEvent(event.id, fields);

      // 通知（非同期・失敗許容）
      void sendNotification({
        team_id: event.team_id,
        notification_type: "event",
        title: `予定変更: ${title.trim()}`,
        message_body: dayOff
          ? `${date} ${DAY_OFF_TITLE}`
          : allDay
            ? `${date} 終日`
            : `${date} ${formatEventTimeRange(startAt, endAt)}`,
        link: `/calendar/${event.id}`,
        meta: { event_title: title.trim() },
      });

      // Web Push 通知（非同期・失敗許容。編集者本人には送られない）
      void sendPushNotification({
        teamId: event.team_id,
        title: "📅 イベントが更新されました",
        body: title.trim(),
        url: `/calendar/${event.id}`,
        tag: `event-${event.id}`,
        notificationType: "event",
      });

      // 日時・集合時間・場所が変わった場合のみ LINE 共有を案内する（閉じたら従来どおり完了扱い）
      const changes = getEventShareChanges(event, updated);
      if (changes.length > 0) {
        setShareText(
          formatEventShareText({
            mode: "update",
            teamName,
            eventId: event.id,
            title: updated.title,
            changes,
          })
        );
        return;
      }

      onUpdated();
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
            {confirmAs ? `${getTentativeConfirmLabel(confirmAs)}として確定` : "イベント編集"}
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
          {confirmAs && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
              仮予定を{getTentativeConfirmLabel(confirmAs)}として確定します。保護者の参加可否の回答はそのまま引き継がれます。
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
            {/* 仮予定の確定・仮予定の編集では種別を固定する（確定は詳細画面の確定ボタンから行う） */}
            {confirmAs || tentativeEdit ? (
              <p className="flex min-h-[44px] items-center text-sm font-medium text-gray-900">
                {EVENT_TYPE_LABELS[eventType]}
                {tentativeEdit && (
                  <span className="ml-2 text-xs font-normal text-gray-500">
                    （確定は詳細画面の「確定」ボタンから行えます）
                  </span>
                )}
              </p>
            ) : (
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
            )}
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
              <label htmlFor="event-all-day-edit" className="text-sm font-medium text-gray-700">
                終日
              </label>
              <button
                id="event-all-day-edit"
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
                <label htmlFor="edit-event-end-time" className="mb-1 block text-sm font-medium text-gray-700">終了時間</label>
                <input
                  id="edit-event-end-time"
                  type="time"
                  className={cn(
                    "w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-green-500/20",
                    endUndecided && "bg-gray-100 text-gray-400"
                  )}
                  value={endTime}
                  disabled={endUndecided}
                  onChange={(e) => setEndTime(e.target.value)}
                />
                <label className="flex min-h-[44px] items-center gap-2 text-sm text-gray-700">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-gray-300"
                    checked={endUndecided}
                    onChange={(e) => setEndUndecided(e.target.checked)}
                  />
                  未定
                </label>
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
            <MapUrlField
              id="edit-event-location-map-url"
              label="地図リンク（任意）"
              className="mt-2"
              value={locationMapUrl}
              onChange={setLocationMapUrl}
              error={locationMapUrlError}
            />
          </div>

          {/* 集合情報（練習なし・仮予定では不要なので非表示） */}
          {!dayOff && !tentativeEdit && (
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
            <MapUrlField
              id="edit-event-meeting-place-map-url"
              label="集合場所の地図リンク（任意）"
              className="mt-3"
              value={meetingPlaceMapUrl}
              onChange={setMeetingPlaceMapUrl}
              error={meetingPlaceMapUrlError}
            />
            <div className="mt-3">
              <label className="mb-1 block text-xs font-medium text-gray-600">持ち物</label>
              <input
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-green-500/20"
                placeholder="例: グローブ、バット、お弁当"
                value={itemsToBring}
                onChange={(e) => setItemsToBring(e.target.value)}
              />
            </div>
          </div>
          )}

          {/* 繰り返し設定（練習なしでも「毎週日曜は練習なし」等で使うため表示。仮予定は 1 日ごとのため出さない） */}
          {showRecurrence && (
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
                      name="recurrenceEndEdit"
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
                      name="recurrenceEndEdit"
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
          )}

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

          {/* 添付画像（追加・削除は保存を待たず即時反映。練習なし・仮予定では使わないため非表示） */}
          {!dayOff && !tentativeEdit && (
          <div>
            <p className="mb-1 block text-sm font-medium text-gray-700">添付画像（任意）</p>
            {attachments.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-2">
                {attachments.map((attachment, i) => {
                  const isDeleting = deletingAttachmentId === attachment.id;
                  return (
                    <div key={attachment.id} className="relative">
                      <Image
                        src={attachment.image_url}
                        alt={`添付画像${i + 1}`}
                        width={80}
                        height={80}
                        unoptimized
                        className={cn(
                          "h-20 w-20 rounded-lg object-cover",
                          isDeleting && "opacity-50"
                        )}
                      />
                      <button
                        type="button"
                        aria-label={`添付画像${i + 1}を削除`}
                        className="absolute -right-1 -top-1 flex h-6 w-6 items-center justify-center rounded-full bg-red-500 text-xs text-white shadow disabled:opacity-50"
                        onClick={() => handleAttachmentDelete(attachment)}
                        disabled={isDeleting || isUploading}
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
            <label
              className={cn(
                "flex w-full min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-lg border-2 border-dashed border-gray-300 py-3 text-sm text-gray-400 transition-colors hover:border-gray-400 hover:text-gray-500",
                isUploading && "cursor-wait"
              )}
            >
              <input
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={handleAttachmentUpload}
                disabled={isUploading}
              />
              {isUploading ? (
                <>
                  <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24" aria-hidden="true">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 0 1 8-8v4a4 4 0 0 0-4 4H4z" />
                  </svg>
                  アップロード中...
                </>
              ) : (
                <>
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                  </svg>
                  画像を追加
                </>
              )}
            </label>
            {attachmentError && (
              <p className="mt-1 text-sm text-red-600">{attachmentError}</p>
            )}
          </div>
          )}

          {submitError && (
            <p role="alert" className="text-sm text-red-600">{submitError}</p>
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
              {isSubmitting ? "保存中..." : confirmAs ? "確定する" : "保存"}
            </Button>
          </div>
        </div>
      </div>

      {shareText && (
        <LineShareDialog
          title={confirmAs ? "予定を確定しました" : "イベントを更新しました"}
          text={shareText}
          onClose={onUpdated}
        />
      )}
    </div>
  );
}

export default function EventDetailPage() {
  const params = useParams();
  const router = useRouter();
  const eventId = params.eventId as string;
  const { currentTeam, currentMembership, isLoading: teamLoading } = useCurrentTeam();
  const { canCreateEvents } = usePermission(currentMembership?.permission_group ?? null, currentMembership?.is_admin ?? false);

  const [event, setEvent] = useState<Event | null>(null);
  const [attachments, setAttachments] = useState<EventAttachment[]>([]);
  const [attendanceSummary, setAttendanceSummary] = useState<EventAttendanceSummary | null>(null);
  // 添付画像の拡大表示（null = 閉じている）
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // 編集モーダル
  const [showEditModal, setShowEditModal] = useState(false);
  // 仮予定の確定（確定する種別を選んで編集モーダルを開く。null = 閉じている）
  const [confirmAs, setConfirmAs] = useState<EventType | null>(null);

  // 複製モーダル（作成モーダルを複製元プリセット付きで開く）
  const [showDuplicateModal, setShowDuplicateModal] = useState(false);

  // LINE 共有ダイアログ（作成・編集後と同じ LineShareDialog を使う）
  const [showShareDialog, setShowShareDialog] = useState(false);

  // 削除確認
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const canEdit = canCreateEvents();

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      // 予定本体・添付画像・出欠集計を 1 回の取得で受け取る（get_event_detail）。
      // 練習なしは出欠自体がないため、出欠は取得せず集計も出さない
      const detail = await getEventDetail(eventId);
      setEvent(detail.event);
      setAttachments(detail.attachments);
      setAttendanceSummary(
        detail.attendance && !isDayOff(detail.event.event_type) ? detail.attendance.summary : null
      );
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setIsLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    if (!teamLoading) {
      fetchData();
    }
  }, [teamLoading, fetchData]);

  // イベント削除
  const handleDelete = async () => {
    setIsDeleting(true);
    try {
      await deleteEvent(eventId);
      invalidateEventDetail(eventId);
      // 削除したイベントの月のカレンダーに戻る
      const parts = event ? getJstParts(event.start_at) : null;
      router.push(
        parts ? `/calendar?year=${parts.year}&month=${parts.month}` : "/calendar"
      );
    } catch (err) {
      alert(getErrorMessage(err));
      setIsDeleting(false);
      setShowDeleteConfirm(false);
    }
  };

  // 編集完了（仮予定の確定を含む）
  const handleEventUpdated = () => {
    setShowEditModal(false);
    setConfirmAs(null);
    fetchData();
  };

  // 複製完了: 作成した予定の月のカレンダーへ移動する
  const handleEventDuplicated = (createdDate: string) => {
    setShowDuplicateModal(false);
    const [y, m] = createdDate.split("-").map(Number);
    router.push(y && m ? `/calendar?year=${y}&month=${m}` : "/calendar");
  };

  if (isLoading || teamLoading) {
    return <Loading text="イベント情報を読み込み中..." />;
  }

  if (error) {
    return <ErrorDisplay message={error} onRetry={fetchData} />;
  }

  if (!event) {
    return <ErrorDisplay title="イベントが見つかりません" message="指定されたイベントは存在しません。" />;
  }

  // 準備手伝いは試合系イベント（練習試合・公式戦）のみ集計表示
  const isSetupEvent = isRoleEvent(event.event_type);
  // 救護係・投球数カウントは公式戦のみ、球審・塁審は練習試合のみ集計表示
  const showSupportRoles = usesSupportRoles(event.event_type);
  const showUmpireRoles = usesUmpireRoles(event.event_type);
  // 終日イベント（練習なし含む）は 00:00 を表示せず日付のみにする
  const isAllDayEvent = event.is_all_day || isDayOff(event.event_type);
  // 仮予定は保護者の参加可否だけを集める（選手の集計は出さず、確定ボタンを出す）
  const tentative = isTentative(event.event_type);

  // 戻り先はイベント日付の月を表示する（通知などから直接来た場合でも、
  // このイベントの月のカレンダーに戻れるようにする）
  const { year: eventYear, month: eventMonth } = getJstParts(event.start_at);
  const calendarBackHref = `/calendar?year=${eventYear}&month=${eventMonth}`;

  return (
    <div className="space-y-4 p-4">
      {/* 戻るリンク */}
      <div className="flex items-center justify-between">
        <Link
          href={calendarBackHref}
          className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 p-2 text-sm text-gray-500 hover:text-gray-700"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
          </svg>
          カレンダーに戻る
        </Link>
        {canEdit && (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setShowEditModal(true)}>
              <svg className="mr-1 h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0 1 15.75 21H5.25A2.25 2.25 0 0 1 3 18.75V8.25A2.25 2.25 0 0 1 5.25 6H10" />
              </svg>
              編集
            </Button>
            {/* 仮予定は一括登録画面から登録するため複製しない */}
            {!tentative && (
            <Button size="sm" variant="outline" onClick={() => setShowDuplicateModal(true)}>
              <svg className="mr-1 h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 17.25v3.375c0 .621-.504 1.125-1.125 1.125h-9.75a1.125 1.125 0 0 1-1.125-1.125V7.875c0-.621.504-1.125 1.125-1.125H6.75a9.06 9.06 0 0 1 1.5.124m7.5 10.376h3.375c.621 0 1.125-.504 1.125-1.125V11.25c0-4.46-3.243-8.161-7.5-8.876a9.06 9.06 0 0 0-1.5-.124H9.375c-.621 0-1.125.504-1.125 1.125v3.5m7.5 10.375H9.375a1.125 1.125 0 0 1-1.125-1.125v-9.25m12 6.625v-1.875a3.375 3.375 0 0 0-3.375-3.375h-1.5a1.125 1.125 0 0 1-1.125-1.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H9.75" />
              </svg>
              複製
            </Button>
            )}
            <Button size="sm" variant="outline" className="text-red-600 hover:bg-red-50 hover:text-red-700" onClick={() => setShowDeleteConfirm(true)}>
              <svg className="mr-1 h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
              </svg>
              削除
            </Button>
          </div>
        )}
      </div>

      {/* 仮予定の案内（タイトルより上に出して、仮予定だと最初に分かるようにする） */}
      {tentative && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          仮予定です。保護者の方は参加できるかどうかを「出欠回答」から回答してください。
        </p>
      )}

      {/* イベント情報 */}
      <Card>
        <CardContent className="space-y-3 pt-4">
          {/* イベント名の行: 長いイベント名はテキストだけ折り返し、LINE 共有ボタンは1行目の右端に固定
              （表示条件は作成・編集後に共有ダイアログが出る人 = canEdit と同じ） */}
          <div className="flex items-start gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <EventTypeBadge type={event.event_type} className="text-xs" />
              {(event.recurrence_rule || event.parent_event_id) && (
                <span className="shrink-0 text-xs text-gray-400">↺ 繰り返し</span>
              )}
              <h1 className="min-w-0 break-words text-lg font-bold text-gray-900">{event.title}</h1>
            </div>
            {canEdit && (
              <Button
                variant="line"
                size="sm"
                className="shrink-0"
                onClick={() => setShowShareDialog(true)}
              >
                LINEで共有
              </Button>
            )}
          </div>

          <div className="space-y-2 text-sm text-gray-900">
            <div className="flex items-center gap-2">
              <svg className="h-4 w-4 text-gray-400" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
              </svg>
              <p>
                {/* 練習なしは従来どおり日付のみ、それ以外の終日イベントは（終日）を付ける。
                    時間帯は終了「未定」なら「09:00〜未定」 */}
                {isDayOff(event.event_type)
                  ? formatDateOnly(event.start_at)
                  : isAllDayEvent
                    ? `${formatDateOnly(event.start_at)}（終日）`
                    : `${formatDateOnly(event.start_at)}${formatEventTimeRange(event.start_at, event.end_at)}`}
              </p>
            </div>
            {event.location && (
              <div className="flex items-center gap-2">
                <svg className="h-4 w-4 flex-shrink-0 text-gray-400" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1 1 15 0Z" />
                </svg>
                <span className="min-w-0 break-words">{event.location}</span>
                <MapLinkIcon
                  name={event.location}
                  mapUrl={event.location_map_url}
                  label="場所の地図を開く（新しいタブ）"
                />
              </div>
            )}
          </div>

          {event.description && (
            <p className="whitespace-pre-wrap text-sm text-gray-900">{event.description}</p>
          )}

          {/* 添付画像（タップで拡大） */}
          {attachments.length > 0 && (
            <div className="grid grid-cols-3 gap-2">
              {attachments.map((attachment, i) => (
                <button
                  key={attachment.id}
                  type="button"
                  aria-label={`添付画像${i + 1}を拡大表示`}
                  onClick={() => setLightboxIndex(i)}
                  className="relative aspect-square overflow-hidden rounded-lg bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-500"
                >
                  <Image
                    src={attachment.image_url}
                    alt=""
                    fill
                    unoptimized
                    sizes="(max-width: 640px) 33vw, 200px"
                    className="cursor-zoom-in object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* 仮予定の確定ボタン（作成・編集できる人のみ） */}
      {tentative && canEdit && (
        <Card>
          <CardContent className="space-y-3 pt-4">
            <p className="text-sm text-gray-700">
              確定として登録する場合は、ボタンを押してください
            </p>
            <div className="grid grid-cols-3 gap-3">
              {TENTATIVE_CONFIRM_OPTIONS.map((opt) => (
                <Button key={opt.value} onClick={() => setConfirmAs(opt.value)}>
                  {opt.label}
                </Button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* 集合情報カード */}
      {(event.meeting_time || event.meeting_place || event.items_to_bring || event.recurrence_rule) && (
        <Card>
          <CardContent className="pt-4">
            <h2 className="mb-3 text-sm font-semibold text-gray-700">集合情報</h2>
            <div className="space-y-2">
              {event.meeting_time && (
                <div className="flex items-center gap-2 text-sm">
                  <svg className="h-4 w-4 flex-shrink-0 text-green-500" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
                  </svg>
                  <span className="text-gray-500">集合時間</span>
                  <span className="font-medium text-gray-900">{formatTimeOnly(event.meeting_time)}</span>
                </div>
              )}
              {event.meeting_place && (
                <div className="flex items-center gap-2 text-sm">
                  <svg className="h-4 w-4 flex-shrink-0 text-green-500" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1 1 15 0Z" />
                  </svg>
                  <span className="flex-shrink-0 text-gray-500">集合場所</span>
                  <span className="min-w-0 break-words font-medium text-gray-900">{event.meeting_place}</span>
                  <MapLinkIcon
                    name={event.meeting_place}
                    mapUrl={event.meeting_place_map_url}
                    label="集合場所の地図を開く（新しいタブ）"
                  />
                </div>
              )}
              {event.items_to_bring && (
                <div className="flex items-start gap-2 text-sm">
                  <svg className="mt-0.5 h-4 w-4 flex-shrink-0 text-green-500" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 10.5V6a3.75 3.75 0 1 0-7.5 0v4.5m11.356-1.993 1.263 12c.07.665-.45 1.243-1.119 1.243H4.25a1.125 1.125 0 0 1-1.12-1.243l1.264-12A1.125 1.125 0 0 1 5.513 7.5h12.974c.576 0 1.059.435 1.119 1.007Z" />
                  </svg>
                  <span className="text-gray-500 flex-shrink-0">持ち物</span>
                  <span className="font-medium text-gray-900">{event.items_to_bring}</span>
                </div>
              )}
              {event.recurrence_rule && (
                <div className="flex items-center gap-2 text-sm">
                  <span className="text-base text-green-500">↺</span>
                  <span className="text-gray-500">繰り返し</span>
                  <span className="font-medium text-gray-900">{formatRRuleLabel(event.recurrence_rule)}</span>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* 出欠集計（選手・監督コーチ・保護者別。練習なしは出欠自体がないため出さない） */}
      {!isDayOff(event.event_type) && attendanceSummary && (
        <Card>
          <CardContent className="pt-4">
            <h2 className="mb-3 text-sm font-semibold text-gray-700">出欠状況</h2>
            <div className="space-y-2">
              {/* 仮予定は保護者の参加可否だけを集めるため選手の行を出さない */}
              {[
                ...(tentative ? [] : [{ label: "選手", counts: attendanceSummary.players }]),
                { label: "監督・コーチ", counts: attendanceSummary.coaches },
                { label: "保護者", counts: attendanceSummary.parents },
              ].map(({ label, counts }) => (
                <div key={label} className="flex items-center justify-between">
                  <span className="shrink-0 whitespace-nowrap text-sm font-medium text-gray-700">{label}</span>
                  <div className="flex flex-wrap items-center justify-end gap-3 text-xs">
                    <span className="font-medium text-green-600">参加 {counts.attending}</span>
                    <span className="font-medium text-red-600">欠席 {counts.absent}</span>
                    <span className="font-medium text-yellow-600">未定 {counts.undecided}</span>
                    <span className="font-medium text-gray-400">未回答 {counts.noResponse}</span>
                  </div>
                </div>
              ))}
              {/* 「参加」と回答した保護者（選手以外の回答者）のうち「父」（user_children.relationship = '父'）の人数。
                  0 人でも表示。カレンダー・参加者一覧と同じ数え方の値で、監督・コーチ区分の父も含むため
                  特定の区分の行には付けず、3 区分の下に独立した行として右寄せ（数値群と同じ側）で出す */}
              <p className="text-right text-xs font-medium text-blue-600">
                うち父 {attendanceSummary.fatherCount}人（監督・コーチを含む）
              </p>
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-gray-100 pt-2 text-xs">
              {attendanceSummary.responseRate !== null ? (
                <span className="text-gray-500">
                  回答率 {attendanceSummary.responseRate}%（{attendanceSummary.responded}/{attendanceSummary.totalMembers}人）
                </span>
              ) : (
                <span className="text-gray-500">回答 {attendanceSummary.responded}人</span>
              )}
              {isSetupEvent && (
                <span className="flex flex-wrap justify-end gap-x-3 gap-y-1">
                  <span className="font-medium text-orange-600">
                    🙋準備、運搬OK {attendanceSummary.canHelpSetup}人
                  </span>
                  {/* 役割チェックは担当可能な人がいるときだけ表示する */}
                  {attendanceSummary.canScore > 0 && (
                    <span className="font-medium text-blue-600">
                      📋スコアラー {attendanceSummary.canScore}人
                    </span>
                  )}
                  {showSupportRoles && attendanceSummary.canFirstAid > 0 && (
                    <span className="font-medium text-red-600">
                      🏥救護 {attendanceSummary.canFirstAid}人
                    </span>
                  )}
                  {showSupportRoles && attendanceSummary.canPitchCount > 0 && (
                    <span className="font-medium text-purple-600">
                      🔢投球数 {attendanceSummary.canPitchCount}人
                    </span>
                  )}
                  {/* 練習試合は審判をチーム内で分担するため球審・塁審を表示 */}
                  {showUmpireRoles && attendanceSummary.canPlateUmpire > 0 && (
                    <span className="font-medium text-teal-700">
                      ⚖️球審 {attendanceSummary.canPlateUmpire}人
                    </span>
                  )}
                  {showUmpireRoles && attendanceSummary.canBaseUmpire > 0 && (
                    <span className="font-medium text-indigo-600">
                      🏁塁審 {attendanceSummary.canBaseUmpire}人
                    </span>
                  )}
                </span>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* ナビゲーションボタン（練習なしは集まり自体がないため出欠・参加者を出さない） */}
      {!isDayOff(event.event_type) && (
      <div className="grid grid-cols-2 gap-3">
        <Link href={`/calendar/${eventId}/attendance`} className="block">
          <Card className="h-full cursor-pointer transition-colors hover:bg-gray-50">
            <CardContent className="flex flex-col items-center gap-2 py-5">
              <svg className="h-8 w-8 text-green-600" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 0 0 2.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 0 0-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 0 0 .75-.75 2.25 2.25 0 0 0-.1-.664m-5.8 0A2.251 2.251 0 0 1 13.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25ZM6.75 12h.008v.008H6.75V12Zm0 3h.008v.008H6.75V15Zm0 3h.008v.008H6.75V18Z" />
              </svg>
              <span className="text-sm font-semibold text-gray-700">出欠回答</span>
            </CardContent>
          </Card>
        </Link>
        <Link href={`/calendar/${eventId}/members`} className="block">
          <Card className="h-full cursor-pointer transition-colors hover:bg-gray-50">
            <CardContent className="flex flex-col items-center gap-2 py-5">
              <svg className="h-8 w-8 text-blue-600" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 0 1 8.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0 1 11.964-3.07M12 6.375a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0Zm8.25 2.25a2.625 2.625 0 1 1-5.25 0 2.625 2.625 0 0 1 5.25 0Z" />
              </svg>
              <span className="text-sm font-semibold text-gray-700">参加者リスト</span>
            </CardContent>
          </Card>
        </Link>
      </div>
      )}

      {/* 編集モーダル */}
      {showEditModal && event && (
        <EditEventModal
          event={event}
          teamName={currentTeam?.name ?? ""}
          attachments={attachments}
          onAttachmentsChange={setAttachments}
          onClose={() => setShowEditModal(false)}
          onUpdated={handleEventUpdated}
        />
      )}

      {/* 仮予定の確定（種別を固定した編集モーダル） */}
      {confirmAs && event && (
        <EditEventModal
          event={event}
          teamName={currentTeam?.name ?? ""}
          attachments={attachments}
          onAttachmentsChange={setAttachments}
          confirmAs={confirmAs}
          onClose={() => setConfirmAs(null)}
          onUpdated={handleEventUpdated}
        />
      )}

      {/* 添付画像の拡大表示 */}
      {lightboxIndex !== null && attachments.length > 0 && (
        <ImageLightbox
          images={attachments.map((a) => a.image_url)}
          initialIndex={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
        />
      )}

      {/* 複製モーダル（内容プリセット済みの作成モーダル） */}
      {showDuplicateModal && event && (
        <CreateEventModal
          teamId={event.team_id}
          teamName={currentTeam?.name ?? ""}
          duplicateFrom={event}
          onClose={() => setShowDuplicateModal(false)}
          onCreated={handleEventDuplicated}
        />
      )}

      {/* LINE 共有ダイアログ（本文は作成時と同じ形式） */}
      {showShareDialog && (
        <LineShareDialog
          title="イベントをLINEで共有"
          text={formatEventShareText({
            mode: "create",
            teamName: currentTeam?.name ?? "",
            eventId: event.id,
            title: event.title,
            event,
          })}
          onClose={() => setShowShareDialog(false)}
        />
      )}

      {/* 削除確認ダイアログ */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="mx-4 w-full max-w-sm rounded-2xl bg-white p-6">
            <h3 className="text-lg font-bold text-gray-900">イベントを削除</h3>
            <p className="mt-2 text-sm text-gray-600">
              「{event.title}」を削除しますか？この操作は取り消せません。
            </p>
            <div className="mt-4 flex gap-3">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => setShowDeleteConfirm(false)}
                disabled={isDeleting}
              >
                キャンセル
              </Button>
              <Button
                className="flex-1 bg-red-600 hover:bg-red-700"
                onClick={handleDelete}
                disabled={isDeleting}
              >
                {isDeleting ? "削除中..." : "削除する"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
