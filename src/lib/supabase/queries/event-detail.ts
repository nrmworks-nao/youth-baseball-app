import { supabase } from "@/lib/supabase/client";
import {
  dedupePlayerRows,
  summarizeEventAttendance,
  type EventAttendanceSummary,
} from "@/lib/utils/event-attendance-summary";
import { isTentative } from "@/lib/utils/event-types";
import type { Event, EventAttachment } from "@/types";

/**
 * 予定詳細（/calendar/[eventId]）と、そこから移動する参加者リスト・出欠回答の取得。
 *
 * 予定本体・添付画像・出欠の全行（選手名・回答者の表示名と写真つき）・集計の母数・続柄を、
 * Postgres 関数 get_event_detail（20261015000001_get_event_detail.sql、SECURITY INVOKER）で
 * 1 回のリクエストで取得する。集計（重複排除・区分の振り分け・父の人数）は
 * event-attendance-summary.ts で行う。
 *
 * 予定詳細は開くたびに取り直し、結果をタブ内のメモリに残す。参加者リスト・出欠回答は、
 * EVENT_DETAIL_REUSE_MS 以内に取得した同じ予定の結果があればそれを使う（予定詳細から移動したときの取り直しを省く）。
 * 出欠を回答・変更したら invalidateEventDetail() で捨てる。ログアウト・別ユーザーでのログインでは全部捨てる。
 */

/** 予定詳細で取得した結果を、参加者リスト・出欠回答で使い回す時間 */
const EVENT_DETAIL_REUSE_MS = 60 * 1000;

/** 出欠の 1 行（event_attendances の全列＋選手名・回答者の表示名と写真） */
export interface EventDetailAttendanceRow {
  id: string;
  event_id: string;
  team_id: string;
  player_id: string | null;
  user_id: string | null;
  status: string;
  note: string | null;
  responded_by: string | null;
  responded_at: string | null;
  can_help_setup: boolean | null;
  can_score: boolean | null;
  can_first_aid: boolean | null;
  can_pitch_count: boolean | null;
  can_plate_umpire: boolean | null;
  can_base_umpire: boolean | null;
  players: {
    name: string;
    number: number | null;
    grade: number | null;
    card_photo_url: string | null;
  } | null;
  users: { display_name: string; avatar_url: string | null } | null;
}

/** 在籍中の選手（出欠の対象者） */
export interface EventTargetPlayer {
  id: string;
  name: string;
  number: number | null;
  grade: number | null;
  card_photo_url: string | null;
}

export interface EventDetailAttendance {
  /** 出欠の行（同じ選手の行が複数あれば最新の回答だけ） */
  rows: EventDetailAttendanceRow[];
  /** 在籍中の選手（背番号順） */
  activePlayers: EventTargetPlayer[];
  /** 出欠集計（予定詳細の「出欠状況」） */
  summary: EventAttendanceSummary;
  /** 選手以外で回答した人の続柄（user_id → 父 / 母 など。複数あれば最初に登録したもの） */
  relationships: Map<string, string>;
}

export interface EventDetail {
  event: Event;
  attachments: EventAttachment[];
  /** 「練習なし」は出欠を取らないため null（includeDayOffAttendance のときを除く） */
  attendance: EventDetailAttendance | null;
}

/** get_event_detail の戻り値（jsonb） */
interface EventDetailResponse {
  event: Event;
  attachments: EventAttachment[];
  attendance: {
    rows: EventDetailAttendanceRow[];
    active_players: EventTargetPlayer[];
    active_members: { user_id: string; permission_group: string }[];
    relationships: { user_id: string; relationship: string | null }[];
  } | null;
}

/** get_event_detail の戻り値から画面で使う形を作る（集計は予定詳細・参加者リスト・出欠回答で共通） */
export function toEventDetail(response: EventDetailResponse): EventDetail {
  const { event, attachments, attendance } = response;
  if (!attendance) return { event, attachments, attendance: null };

  const rows = dedupePlayerRows(attendance.rows);
  const relationships = new Map<string, string>();
  const fatherUserIds = new Set<string>();
  for (const r of attendance.relationships) {
    if (r.relationship && !relationships.has(r.user_id)) relationships.set(r.user_id, r.relationship);
    if (r.relationship === "父") fatherUserIds.add(r.user_id);
  }

  return {
    event,
    attachments,
    attendance: {
      rows,
      activePlayers: attendance.active_players,
      summary: summarizeEventAttendance({
        eventId: event.id,
        rows,
        activePlayerCount: attendance.active_players.length,
        activeMembers: attendance.active_members,
        fatherUserIds,
        // 仮予定は保護者の参加可否だけを集めるため、選手を集計しない
        includePlayers: !isTentative(event.event_type),
      }),
      relationships,
    },
  };
}

async function requestEventDetail(
  eventId: string,
  includeDayOffAttendance: boolean
): Promise<EventDetail> {
  const { data, error } = await supabase.rpc("get_event_detail", {
    p_event_id: eventId,
    p_include_day_off_attendance: includeDayOffAttendance,
  });
  if (error) throw error;
  if (data === null) {
    // 見えない・存在しない予定（以前の .single() と同じ「データが見つかりませんでした。」にする）
    throw { code: "PGRST116", message: "event not found", details: null, hint: null };
  }
  return toEventDetail(data as EventDetailResponse);
}

/** 予定 ID → 取得結果 */
const cache = new Map<string, { promise: Promise<EventDetail>; at: number }>();

let authWatching = false;
let watchedUserId: string | null | undefined;

/**
 * ログアウト・別ユーザーでのログインで、前のユーザーの結果を捨てる
 * （キーにユーザー ID を含めると getClaims の JWKS 取得が予定詳細に増えるため、ここで捨てる。my-data.ts と同じ方式）
 */
function watchAuthUser() {
  if (authWatching || typeof window === "undefined") return;
  authWatching = true;
  // コールバック内で supabase の処理を await しないこと
  supabase.auth.onAuthStateChange((_event, session) => {
    const userId = session?.user.id ?? null;
    if (watchedUserId !== undefined && watchedUserId !== userId) cache.clear();
    watchedUserId = userId;
  });
}

/**
 * 予定詳細を取得する
 *
 * - reuse: true なら EVENT_DETAIL_REUSE_MS 以内に取得した結果を使う（参加者リスト・出欠回答の初回表示）。
 *   false なら必ず取り直す（予定詳細、再読み込み、出欠の登録後）
 * - includeDayOffAttendance: 「練習なし」でも出欠を返す（参加者リスト・出欠回答）
 */
export async function getEventDetail(
  eventId: string,
  options: { reuse?: boolean; includeDayOffAttendance?: boolean } = {}
): Promise<EventDetail> {
  const { reuse = false, includeDayOffAttendance = false } = options;
  watchAuthUser();

  const cached = cache.get(eventId);
  if (reuse && cached && Date.now() - cached.at < EVENT_DETAIL_REUSE_MS) {
    try {
      const detail = await cached.promise;
      // 練習なしで出欠を省いた結果は、出欠が要る画面では使えない
      if (!includeDayOffAttendance || detail.attendance !== null) return detail;
    } catch {
      // 失敗した取得は使わず取り直す
    }
  }

  const promise = requestEventDetail(eventId, includeDayOffAttendance);
  const entry = { promise, at: Date.now() };
  cache.set(eventId, entry);
  promise.catch(() => {
    if (cache.get(eventId) === entry) cache.delete(eventId);
  });
  return promise;
}

/** 出欠の回答・変更、予定の削除のあとに呼ぶ（使い回さず取り直す） */
export function invalidateEventDetail(eventId: string): void {
  cache.delete(eventId);
}
