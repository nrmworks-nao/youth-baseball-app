"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";
import { createEvent, uploadEventAttachment } from "@/lib/supabase/queries/events";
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
import {
  END_BEFORE_START_MESSAGE,
  formatEventTimeRange,
  isEndTimeBeforeStart,
} from "@/lib/utils/event-time";
import { validateEventMapUrls } from "@/lib/utils/map-link";
import { MapUrlField } from "@/components/features/calendar/map-url-field";
import { PendingAttachmentPicker } from "@/components/features/calendar/pending-attachment-picker";
import { LineShareDialog } from "@/components/features/share/line-share-dialog";
import { formatEventShareText } from "@/lib/line/share";
import type { Event, EventType, PendingEventImage } from "@/types";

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
 * duplicateFrom を渡すと、日付以外の内容（タイトル・種別・場所と地図リンク・時間（終了「未定」を含む）・
 * 集合情報と地図リンク・持ち物・メモ）をプリセットし、日付は翌週同曜日を既定にする。
 * 繰り返し設定（日付に紐づく設定のため）と添付画像（複製元のファイルを持たないため）は複製しない。
 *
 * 添付画像（練習なし以外）は選んだファイルを手元に保持し、予定の作成に成功してから
 * アップロードする（繰り返し予定は親の予定＝作成した行に添付する）。アップロードに
 * 失敗しても予定の作成は取り消さず、何枚中何枚失敗したかを表示してから閉じる。
 */
export function CreateEventModal({
  teamId,
  teamName,
  initialDate = "",
  duplicateFrom,
  onClose,
  onCreated,
}: {
  teamId: string;
  /** LINE 共有本文の先頭に載せるチーム名 */
  teamName: string;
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
  // 終了時間「未定」（end_at = NULL）。終日の予定は end_at に開始と同じ値を持つため対象外
  const [endUndecided, setEndUndecided] = useState(
    duplicateFrom
      ? duplicateFrom.end_at === null &&
          !duplicateFrom.is_all_day &&
          !isDayOff(duplicateFrom.event_type)
      : false
  );
  const [location, setLocation] = useState(duplicateFrom?.location ?? "");
  const [locationMapUrl, setLocationMapUrl] = useState(
    duplicateFrom?.location_map_url ?? ""
  );
  const [locationMapUrlError, setLocationMapUrlError] = useState<string | null>(null);
  const [description, setDescription] = useState(duplicateFrom?.description ?? "");

  // 集合情報
  const [meetingTime, setMeetingTime] = useState(
    duplicateFrom?.meeting_time ? formatJstTime(duplicateFrom.meeting_time) : ""
  );
  const [meetingPlace, setMeetingPlace] = useState(
    duplicateFrom?.meeting_place ?? ""
  );
  const [meetingPlaceMapUrl, setMeetingPlaceMapUrl] = useState(
    duplicateFrom?.meeting_place_map_url ?? ""
  );
  const [meetingPlaceMapUrlError, setMeetingPlaceMapUrlError] = useState<string | null>(null);
  const [itemsToBring, setItemsToBring] = useState(
    duplicateFrom?.items_to_bring ?? ""
  );

  // 繰り返し設定（複製時もコピーしない: 複製は単発の予定として作る）
  const [recurrenceType, setRecurrenceType] = useState<RecurrenceType>("none");
  const [recurrenceDays, setRecurrenceDays] = useState<number[]>([]);
  const [recurrenceEndType, setRecurrenceEndType] = useState<RecurrenceEndType>("count");
  const [recurrenceCount, setRecurrenceCount] = useState(10);
  const [recurrenceUntil, setRecurrenceUntil] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUploadingImages, setIsUploadingImages] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // 添付画像（作成に成功してからアップロードする）
  const [pendingImages, setPendingImages] = useState<PendingEventImage[]>([]);
  // 作成済みだが画像のアップロードに失敗した場合の結果（表示してから閉じる）
  const [uploadFailure, setUploadFailure] = useState<{
    createdDate: string;
    failed: number;
    total: number;
  } | null>(null);
  // 作成完了後の LINE 共有（null = 非表示）。閉じたら従来の作成完了時の動作を行う
  const [share, setShare] = useState<{ text: string; createdDate: string } | null>(null);

  // プレビュー用 objectURL の解放漏れを防ぐため、作成済みの URL を控えておき、
  // 取り消し時に個別に、モーダルを閉じた（アンマウントした）時に残りをまとめて解放する
  const previewUrlsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const urls = previewUrlsRef.current;
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  const handleAddImages = (files: File[]) => {
    const added = files.map((file) => {
      const previewUrl = URL.createObjectURL(file);
      previewUrlsRef.current.add(previewUrl);
      return {
        id: `${Date.now()}_${Math.random().toString(36).slice(2)}`,
        file,
        previewUrl,
      };
    });
    setPendingImages((prev) => [...prev, ...added]);
  };

  const handleRemoveImage = (id: string) => {
    setPendingImages((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
        previewUrlsRef.current.delete(target.previewUrl);
      }
      return prev.filter((item) => item.id !== id);
    });
  };

  // 共有ダイアログを閉じた時: 画像の失敗表示があればそれに戻し、なければ作成完了として扱う
  const handleShareClose = () => {
    if (!share) return;
    const { createdDate } = share;
    setShare(null);
    if (!uploadFailure) onCreated(createdDate);
  };

  // 作成済み（画像のアップロード失敗を表示中）なら、閉じる操作でも作成完了として扱う
  const handleClose = () => {
    if (uploadFailure) {
      onCreated(uploadFailure.createdDate);
      return;
    }
    onClose();
  };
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
    if (!title.trim() || !date || uploadFailure) return;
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
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("ログインが必要です");

      // JST として解釈させる（オフセットなしだと DB 側で UTC 扱いになり +9 時間ずれる）
      // 終日（練習なし含む）は 00:00 JST で登録する
      // 終了「未定」は end_at = NULL（終日・練習なしは従来どおり開始と同じ 00:00）
      const startAt = buildJstTimestamp(date, allDay ? "00:00" : startTime);
      const endAt = allDay
        ? buildJstTimestamp(date, "00:00")
        : endUndecided
          ? null
          : buildJstTimestamp(date, endTime);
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
        location_map_url: mapUrls.locationMapUrl,
        start_at: startAt,
        end_at: endAt,
        is_all_day: allDay,
        created_by: user.id,
        meeting_time: !dayOff && meetingTime ? buildJstTimestamp(date, meetingTime) : undefined,
        meeting_place: dayOff ? undefined : meetingPlace.trim() || undefined,
        meeting_place_map_url: mapUrls.meetingPlaceMapUrl,
        items_to_bring: dayOff ? undefined : itemsToBring.trim() || undefined,
        recurrence_rule: rrule,
      });

      // 添付画像（練習なし以外）: 作成した予定（繰り返しなら親の予定）にアップロードする。
      // 失敗しても予定の作成は取り消さず、失敗した枚数を数えて最後に表示する
      const imagesToUpload = dayOff ? [] : pendingImages;
      let failedCount = 0;
      if (imagesToUpload.length > 0) {
        setIsUploadingImages(true);
        for (const [index, image] of imagesToUpload.entries()) {
          try {
            await uploadEventAttachment(image.file, created.id, teamId, user.id, index);
          } catch {
            failedCount += 1;
          }
        }
        setIsUploadingImages(false);
      }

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
            : `${date} ${formatEventTimeRange(startAt, endAt)} ${location.trim() ? `場所: ${location.trim()}` : ""}`,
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

      const shareText = formatEventShareText({
        mode: "create",
        teamName,
        eventId: created.id,
        title: created.title,
        event: created,
      });

      if (failedCount > 0) {
        // 作成は完了しているため、失敗を表示してから「閉じる」で onCreated を呼ぶ
        // （共有ダイアログを先に重ねて表示し、閉じると失敗の表示に戻る）
        setUploadFailure({ createdDate: date, failed: failedCount, total: imagesToUpload.length });
        setShare({ text: shareText, createdDate: date });
        setIsSubmitting(false);
        return;
      }

      setShare({ text: shareText, createdDate: date });
    } catch (err) {
      setSubmitError(getErrorMessage(err));
      setIsUploadingImages(false);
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
            onClick={handleClose}
            disabled={isSubmitting}
            aria-label="閉じる"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full p-2 text-gray-400 hover:text-gray-600 disabled:opacity-50"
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
                <label htmlFor="create-event-end-time" className="mb-1 block text-sm font-medium text-gray-700">終了時間</label>
                <input
                  id="create-event-end-time"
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
              id="create-event-location-map-url"
              label="地図リンク（任意）"
              className="mt-2"
              value={locationMapUrl}
              onChange={setLocationMapUrl}
              error={locationMapUrlError}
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
            <MapUrlField
              id="create-event-meeting-place-map-url"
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

          {/* 添付画像（練習なしでは使わないため非表示。作成に成功してからアップロードする） */}
          {!dayOff && (
            <PendingAttachmentPicker
              items={pendingImages}
              onAdd={handleAddImages}
              onRemove={handleRemoveImage}
              disabled={isSubmitting || uploadFailure !== null}
            />
          )}

          {submitError && (
            <p role="alert" className="text-sm text-red-600">{submitError}</p>
          )}

          {uploadFailure ? (
            <div className="space-y-3">
              <p role="alert" className="rounded-lg bg-yellow-50 p-3 text-sm text-yellow-800">
                予定は作成しました。画像{uploadFailure.total}枚中{uploadFailure.failed}枚のアップロードに失敗しました。
                予定の編集画面から追加し直してください。
              </p>
              <Button className="w-full" onClick={handleClose}>
                閉じる
              </Button>
            </div>
          ) : (
            <div className="flex gap-3">
              <Button variant="outline" className="flex-1" onClick={onClose} disabled={isSubmitting}>
                キャンセル
              </Button>
              <Button
                className="flex-1"
                onClick={handleSubmit}
                disabled={!title.trim() || !date || isSubmitting}
              >
                {isUploadingImages ? "画像をアップロード中..." : isSubmitting ? "作成中..." : "作成"}
              </Button>
            </div>
          )}
        </div>
      </div>

      {share && (
        <LineShareDialog
          title="イベントを作成しました"
          text={share.text}
          onClose={handleShareClose}
        />
      )}
    </div>
  );
}
