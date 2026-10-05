/**
 * LINE 共有（URL スキーム方式）
 *
 * LINE Bot は使わず、https://line.me/R/share?text= を開いて投稿者本人の LINE から
 * グループなどへ手動で送ってもらうための本文・URL を組み立てる。
 * 日時の表示はイベント詳細ページと同じ形式（JST 固定）にそろえる。
 */

import { formatJstDateLong, formatJstDateShort, formatJstTime } from "@/lib/utils/datetime";
import { formatEventTimeRange } from "@/lib/utils/event-time";
import { isDayOff } from "@/lib/utils/event-types";
import type { Event } from "@/types";

/** LINE の共有 URL スキーム */
export const LINE_SHARE_BASE_URL = "https://line.me/R/share?text=";

/** 共有本文に載せる連絡本文の最大文字数（超えた分は「…」で省略） */
export const POST_SHARE_BODY_MAX_LENGTH = 100;

/** 値が空のときの表示（場所・集合時間） */
const EMPTY_VALUE_LABEL = "なし";

/** 共有本文を LINE で開く URL にする */
export function buildLineShareUrl(text: string): string {
  return `${LINE_SHARE_BASE_URL}${encodeURIComponent(text)}`;
}

/** 詳細ページの絶対 URL（origin 省略時は window.location.origin を基準にする） */
function buildDetailUrl(path: string, origin?: string): string {
  const base = origin ?? (typeof window !== "undefined" ? window.location.origin : "");
  return `${base}${path}`;
}

/** 先頭から max 文字に切り詰め、超える場合は「…」を付ける（サロゲートペアを分割しない） */
function truncateText(text: string, max: number): string {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  return `${chars.slice(0, max).join("")}…`;
}

/** 連絡（投稿）の共有本文（追加時: 【連絡】・投稿者 / 修正時: 【連絡（更新）】・更新者） */
export function formatPostShareText(params: {
  /** 省略時は追加時の形式 */
  mode?: "create" | "update";
  teamName: string;
  title: string;
  body: string;
  /** 追加時は投稿者名、修正時は更新者名 */
  authorName: string;
  postId: string;
  /** 省略時は window.location.origin */
  origin?: string;
}): string {
  const isUpdate = params.mode === "update";
  const lines = [
    params.teamName,
    `${isUpdate ? "【連絡（更新）】" : "【連絡】"}${params.title}`,
    truncateText(params.body.trim(), POST_SHARE_BODY_MAX_LENGTH),
  ];
  if (params.authorName.trim()) {
    lines.push(`${isUpdate ? "更新者" : "投稿者"}：${params.authorName.trim()}`);
  }
  lines.push(buildDetailUrl(`/posts/${params.postId}`, params.origin));
  return lines.join("\n");
}

/** 共有本文・変更判定に使うイベントの値（DB からは集合時間が null で返ることがある） */
export type EventShareFields = Pick<Event, "start_at" | "end_at" | "is_all_day" | "event_type"> & {
  location?: string | null;
  meeting_time?: string | null;
};

/** 変更された項目（「項目名：変更前 → 変更後」の1行になる） */
export interface EventShareChange {
  label: string;
  before: string;
  after: string;
}

/**
 * イベントの日時をイベント詳細ページと同じ形式にする
 * （練習なし: 日付のみ / 終日: 日付（終日） / それ以外: 日付＋時間帯）
 */
export function formatEventShareDateTime(event: EventShareFields): string {
  const date = formatJstDateLong(event.start_at);
  if (isDayOff(event.event_type)) return date;
  if (event.is_all_day) return `${date}（終日）`;
  return `${date}${formatEventTimeRange(event.start_at, event.end_at)}`;
}

/** 日時の比較（表記ゆれ・タイムゾーン表記の違いを吸収するため時刻値で比べる） */
function isSameTimestamp(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  const ta = new Date(a).getTime();
  const tb = new Date(b).getTime();
  if (Number.isNaN(ta) || Number.isNaN(tb)) return a === b;
  return ta === tb;
}

function normalizeLocation(location: string | null | undefined): string {
  return (location ?? "").trim();
}

/**
 * 修正前後のイベントを比べ、LINE 共有の対象になる変更を返す
 *
 * 比較対象: start_at・end_at（「日時」1行にまとめる）、meeting_time（集合時間）、location（場所）。
 * 空配列なら共有ダイアログを表示しない。
 */
export function getEventShareChanges(
  before: EventShareFields,
  after: EventShareFields
): EventShareChange[] {
  const changes: EventShareChange[] = [];

  if (
    !isSameTimestamp(before.start_at, after.start_at) ||
    !isSameTimestamp(before.end_at, after.end_at)
  ) {
    changes.push({
      label: "日時",
      before: formatEventShareDateTime(before),
      after: formatEventShareDateTime(after),
    });
  }

  if (!isSameTimestamp(before.meeting_time, after.meeting_time)) {
    let beforeLabel = before.meeting_time ? formatJstTime(before.meeting_time) : EMPTY_VALUE_LABEL;
    let afterLabel = after.meeting_time ? formatJstTime(after.meeting_time) : EMPTY_VALUE_LABEL;
    // 時刻が同じで日付だけ変わった場合は日付も添えて「08:30 → 08:30」を避ける
    if (beforeLabel === afterLabel && before.meeting_time && after.meeting_time) {
      beforeLabel = `${formatJstDateShort(before.meeting_time)} ${beforeLabel}`;
      afterLabel = `${formatJstDateShort(after.meeting_time)} ${afterLabel}`;
    }
    changes.push({ label: "集合時間", before: beforeLabel, after: afterLabel });
  }

  const beforeLocation = normalizeLocation(before.location);
  const afterLocation = normalizeLocation(after.location);
  if (beforeLocation !== afterLocation) {
    changes.push({
      label: "場所",
      before: beforeLocation || EMPTY_VALUE_LABEL,
      after: afterLocation || EMPTY_VALUE_LABEL,
    });
  }

  return changes;
}

/** イベントの共有本文（追加時: 【予定】 / 修正時: 【予定変更】） */
export function formatEventShareText(
  params:
    | {
        mode: "create";
        teamName: string;
        eventId: string;
        title: string;
        event: EventShareFields;
        origin?: string;
      }
    | {
        mode: "update";
        teamName: string;
        eventId: string;
        title: string;
        changes: EventShareChange[];
        origin?: string;
      }
): string {
  const url = buildDetailUrl(`/calendar/${params.eventId}`, params.origin);

  if (params.mode === "create") {
    const { event } = params;
    const lines = [
      params.teamName,
      `【予定】${params.title}`,
      `日時：${formatEventShareDateTime(event)}`,
    ];
    if (event.meeting_time) lines.push(`集合時間：${formatJstTime(event.meeting_time)}`);
    const location = normalizeLocation(event.location);
    if (location) lines.push(`場所：${location}`);
    lines.push(url);
    return lines.join("\n");
  }

  return [
    params.teamName,
    `【予定変更】${params.title}`,
    ...params.changes.map((c) => `${c.label}：${c.before} → ${c.after}`),
    url,
  ].join("\n");
}
