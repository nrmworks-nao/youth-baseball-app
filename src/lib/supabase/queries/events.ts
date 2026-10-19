import { RRule } from "rrule";
import { supabase } from "@/lib/supabase/client";
import { getMyChildLinksInTeam, getMyChildPlayerIds } from "@/lib/supabase/my-data";
import { stripExif } from "@/lib/utils/image-resize";
import { getJstStartOfToday } from "@/lib/utils/datetime";
import { ATTENDING_DB_STATUSES } from "@/lib/utils/attendance-status";
import { pickFamilyGuardians, type FamilyGuardian } from "@/lib/utils/family-guardians";
import { summarizeCalendarAttendance } from "@/lib/utils/calendar-attendance";
import {
  collectAttendingParentUserIdsByEvent,
  tallyFathersByEvent,
  type FatherCountAttendanceRow,
} from "@/lib/utils/event-attendance-summary";
import type { Event, EventAttachment, EventAttendance, EventType } from "@/types";

/** イベント添付画像の保存先バケット（public。パス先頭セグメントは teamId） */
const EVENT_ATTACHMENTS_BUCKET = "event-attachments";

/** RRULE 構文バリデーション */
function validateRRule(rrule: string): void {
  try {
    RRule.fromString(`DTSTART:20260101T000000Z\nRRULE:${rrule}`);
  } catch {
    throw new Error("無効なRRULE形式です");
  }
}

/** イベント一覧取得 */
export async function getEvents(teamId: string) {
  const { data, error } = await supabase
    .from("events")
    .select("*")
    .eq("team_id", teamId)
    .order("start_at", { ascending: true });
  if (error) throw error;
  return data as Event[];
}

/** 直近のイベント取得（JST の今日 00:00 以降。開始時刻を過ぎた今日の予定も含む） */
export async function getUpcomingEvents(teamId: string, limit = 3) {
  const { data, error } = await supabase
    .from("events")
    .select("*")
    .eq("team_id", teamId)
    .gte("start_at", getJstStartOfToday().toISOString())
    .order("start_at", { ascending: true })
    .limit(limit);
  if (error) throw error;
  return data as Event[];
}

/** ホーム画面用: 集合情報を含む直近のイベント取得（JST の今日 00:00 以降。開始時刻を過ぎた今日の予定も含む） */
export async function getUpcomingEventsWithMeeting(teamId: string, limit = 3) {
  const { data, error } = await supabase
    .from("events")
    .select("id, title, event_type, start_at, end_at, is_all_day, location, location_map_url, meeting_time, meeting_place, meeting_place_map_url")
    .eq("team_id", teamId)
    .gte("start_at", getJstStartOfToday().toISOString())
    .order("start_at", { ascending: true })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as Array<{
    id: string;
    title: string;
    event_type: string;
    start_at: string;
    end_at: string | null;
    is_all_day: boolean;
    location: string | null;
    location_map_url: string | null;
    meeting_time: string | null;
    meeting_place: string | null;
    meeting_place_map_url: string | null;
  }>;
}

/** イベント作成 */
export async function createEvent(data: {
  team_id: string;
  title: string;
  event_type: EventType;
  description?: string;
  location?: string;
  location_map_url?: string | null;
  start_at: string;
  /** null = 終了時間「未定」 */
  end_at: string | null;
  is_all_day?: boolean;
  created_by: string;
  meeting_time?: string;
  meeting_place?: string;
  meeting_place_map_url?: string | null;
  items_to_bring?: string;
  recurrence_rule?: string;
  parent_event_id?: string;
}) {
  if (data.recurrence_rule) {
    validateRRule(data.recurrence_rule);
  }
  const { data: event, error } = await supabase
    .from("events")
    .insert(data)
    .select()
    .single();
  if (error) throw error;
  return event as Event;
}

/** イベント更新 */
export async function updateEvent(
  eventId: string,
  data: {
    title: string;
    event_type: EventType;
    /** null = メモを消す */
    description?: string | null;
    /** null = 場所を消す */
    location?: string | null;
    location_map_url?: string | null;
    start_at: string;
    /** null = 終了時間「未定」 */
    end_at: string | null;
    is_all_day?: boolean;
    meeting_time?: string | null;
    meeting_place?: string | null;
    meeting_place_map_url?: string | null;
    items_to_bring?: string | null;
    recurrence_rule?: string | null;
  }
) {
  if (data.recurrence_rule) {
    validateRRule(data.recurrence_rule);
  }
  const { data: event, error } = await supabase
    .from("events")
    .update(data)
    .eq("id", eventId)
    .select()
    .single();
  if (error) throw error;
  return event as Event;
}

/** 仮予定の 1 日分の日時（一括登録で日付ごとに 1 行作る） */
export interface TentativeEventSlot {
  start_at: string;
  /** null = 終了時間「未定」（終日は start_at と同じ値） */
  end_at: string | null;
  is_all_day: boolean;
}

/**
 * 期間内（start_at が from 以上 to 未満）の仮予定の開始日時を取得する
 * （一括登録画面で、仮予定が登録済みの日を選べなくするため）
 */
export async function getTentativeEventStarts(teamId: string, from: string, to: string) {
  const { data, error } = await supabase
    .from("events")
    .select("start_at")
    .eq("team_id", teamId)
    .eq("event_type", "tentative")
    .gte("start_at", from)
    .lt("start_at", to);
  if (error) throw error;
  return ((data ?? []) as { start_at: string }[]).map((e) => e.start_at);
}

/**
 * 仮予定の一括登録（選んだ日付分の行を 1 回の INSERT で登録する）
 *
 * タイトル・備考は全日共通。出欠は通常の予定と同じ event_attendances に保存される。
 */
export async function createTentativeEvents(data: {
  team_id: string;
  title: string;
  description?: string;
  created_by: string;
  slots: TentativeEventSlot[];
}) {
  if (data.slots.length === 0) return [];
  const rows = data.slots.map((slot) => ({
    team_id: data.team_id,
    title: data.title,
    event_type: "tentative" as const,
    description: data.description,
    start_at: slot.start_at,
    end_at: slot.end_at,
    is_all_day: slot.is_all_day,
    created_by: data.created_by,
  }));
  const { data: events, error } = await supabase.from("events").insert(rows).select();
  if (error) throw error;
  return (events ?? []) as Event[];
}

/**
 * 仮予定を練習・練習試合に確定する
 *
 * 同じ events 行の event_type と入力項目を UPDATE する（event_id が変わらないため、
 * event_attendances の保護者の回答はそのまま引き継がれる。出欠の行には触れない）。
 * まだ仮予定の行だけを更新し、既に確定済み・削除済みならエラーにする（二重の確定と通知を防ぐ）。
 */
export async function confirmTentativeEvent(
  eventId: string,
  data: Parameters<typeof updateEvent>[1]
) {
  const { data: events, error } = await supabase
    .from("events")
    .update(data)
    .eq("id", eventId)
    .eq("event_type", "tentative")
    .select();
  if (error) throw error;
  const event = (events ?? [])[0] as Event | undefined;
  if (!event) {
    throw new Error("この仮予定は既に確定済みか、削除されています。画面を再読み込みしてください");
  }
  return event;
}

/**
 * イベント削除
 *
 * event_attachments の行は ON DELETE CASCADE で削除される。
 * Storage 上の添付画像ファイルは行削除の成功後にベストエフォートで削除する
 * （storage.remove は RLS 拒否をエラーなしでスキップする仕様のため、
 * 画像削除の失敗ではイベント削除自体を失敗扱いにしない）。
 */
export async function deleteEvent(eventId: string) {
  // CASCADE で行が消える前に添付画像のパスを控えておく（取得失敗時は掃除をスキップ）
  let attachmentPaths: string[] = [];
  try {
    const attachments = await getEventAttachments(eventId);
    attachmentPaths = attachments
      .map((a) => eventAttachmentPathFromUrl(a.image_url))
      .filter((p): p is string => p !== null);
  } catch {
    attachmentPaths = [];
  }

  const { error } = await supabase
    .from("events")
    .delete()
    .eq("id", eventId);
  if (error) throw error;

  if (attachmentPaths.length > 0) {
    const { error: storageError } = await supabase.storage
      .from(EVENT_ATTACHMENTS_BUCKET)
      .remove(attachmentPaths);
    if (storageError) {
      console.error("イベント添付画像の削除に失敗しました:", storageError);
    }
  }
}

// ============================================================
// イベント添付画像
// ============================================================

/**
 * 添付画像の public URL から Storage 上のパスを取り出す。
 * event-attachments 以外のURLや形式外のURLは null を返して削除対象から外す。
 */
function eventAttachmentPathFromUrl(url: string): string | null {
  const marker = `/storage/v1/object/public/${EVENT_ATTACHMENTS_BUCKET}/`;
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  const path = url.slice(idx + marker.length).split("?")[0];
  if (!path) return null;
  try {
    return decodeURIComponent(path);
  } catch {
    return null;
  }
}

/** イベント添付画像一覧取得（sort_order 昇順） */
export async function getEventAttachments(eventId: string) {
  const { data, error } = await supabase
    .from("event_attachments")
    .select("*")
    .eq("event_id", eventId)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []) as EventAttachment[];
}

/**
 * イベント添付画像をアップロードして event_attachments に登録する
 *
 * public バケットのため、EXIF メタデータ（位置情報等）を Canvas 再描画で除去してから
 * アップロードする（posts/create と同じ方針。stripExif は JPEG に変換して返す。
 * HEIC/HEIF のみ変換不可でそのまま）。
 * パス: {teamId}/{eventId}/{ランダムID}.{拡張子}
 */
export async function uploadEventAttachment(
  file: File,
  eventId: string,
  teamId: string,
  userId: string,
  sortOrder = 0
) {
  const processed = await stripExif(file);
  const converted = processed !== file;
  const ext = converted ? "jpg" : file.name.split(".").pop()?.toLowerCase() || "jpg";
  const path = `${teamId}/${eventId}/${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from(EVENT_ATTACHMENTS_BUCKET)
    .upload(path, processed, {
      contentType: converted ? "image/jpeg" : file.type,
    });
  if (uploadError) throw uploadError;

  const {
    data: { publicUrl },
  } = supabase.storage.from(EVENT_ATTACHMENTS_BUCKET).getPublicUrl(path);

  const { data, error } = await supabase
    .from("event_attachments")
    .insert({
      event_id: eventId,
      team_id: teamId,
      image_url: publicUrl,
      sort_order: sortOrder,
      uploaded_by: userId,
    })
    .select()
    .single();
  if (error) {
    // 行登録に失敗した場合はアップロード済みファイルを掃除する（ベストエフォート）
    await supabase.storage.from(EVENT_ATTACHMENTS_BUCKET).remove([path]);
    throw error;
  }
  return data as EventAttachment;
}

/**
 * イベント添付画像を削除する
 *
 * event_attachments の行削除に成功した後、Storage のファイルをベストエフォートで削除する。
 * RLS で0行削除（権限なし・削除済み）の場合はエラーにする。
 */
export async function deleteEventAttachment(attachmentId: string, imageUrl: string) {
  const { data: deleted, error } = await supabase
    .from("event_attachments")
    .delete()
    .eq("id", attachmentId)
    .select("id");
  if (error) throw error;
  if (!deleted || deleted.length === 0) {
    throw new Error("画像を削除できませんでした（権限がないか、既に削除されています）");
  }

  const path = eventAttachmentPathFromUrl(imageUrl);
  if (path) {
    const { error: storageError } = await supabase.storage
      .from(EVENT_ATTACHMENTS_BUCKET)
      .remove([path]);
    if (storageError) {
      console.error("イベント添付画像の削除に失敗しました:", storageError);
    }
  }
}

/** 出欠登録（選手）
 *
 * 選手1人につき1行（(event_id, player_id) の部分 UNIQUE インデックスで保証）。
 * 別の保護者が回答済みの場合はその行を上書きする（保護者間で回答を共有）。
 * note は選手のコメント（null で消す。省略〔undefined〕なら変更しない）。
 */
export async function upsertPlayerAttendance(data: {
  event_id: string;
  team_id: string;
  player_id: string;
  status: string;
  note?: string | null;
  responded_by: string;
}) {
  // player_id ベースの upsert
  // 存在チェックが失敗したまま INSERT に進むと UNIQUE 違反で別行作成を試みてしまうため、
  // エラーは握りつぶさず throw する
  const { data: existing, error: existingError } = await supabase
    .from("event_attendances")
    .select("id")
    .eq("event_id", data.event_id)
    .eq("player_id", data.player_id)
    .limit(1)
    .maybeSingle();
  if (existingError) throw existingError;

  if (existing) {
    const { data: attendance, error } = await supabase
      .from("event_attendances")
      .update({
        status: data.status,
        note: data.note,
        responded_by: data.responded_by,
        responded_at: new Date().toISOString(),
      })
      .eq("id", existing.id)
      .select()
      .single();
    if (error) throw error;
    return attendance as EventAttendance;
  } else {
    const { data: attendance, error } = await supabase
      .from("event_attendances")
      .insert({
        ...data,
        responded_at: new Date().toISOString(),
      })
      .select()
      .single();
    if (error) throw error;
    return attendance as EventAttendance;
  }
}

/**
 * 出欠登録（保護者自身）
 * note は保護者自身のコメント（null で消す。省略〔undefined〕なら変更しない）。
 */
export async function upsertUserAttendance(data: {
  event_id: string;
  team_id: string;
  user_id: string;
  status: string;
  note?: string | null;
  can_help_setup?: boolean;
  /** 保護者の役割チェック（スコアラー・救護係・投球数カウント） */
  can_score?: boolean;
  can_first_aid?: boolean;
  can_pitch_count?: boolean;
  /** 練習試合の審判役割チェック（球審・塁審） */
  can_plate_umpire?: boolean;
  can_base_umpire?: boolean;
}) {
  const { data: existing, error: existingError } = await supabase
    .from("event_attendances")
    .select("id")
    .eq("event_id", data.event_id)
    .eq("user_id", data.user_id)
    .is("player_id", null)
    .limit(1)
    .maybeSingle();
  if (existingError) throw existingError;

  if (existing) {
    const { data: attendance, error } = await supabase
      .from("event_attendances")
      .update({
        status: data.status,
        note: data.note,
        can_help_setup: data.can_help_setup,
        can_score: data.can_score,
        can_first_aid: data.can_first_aid,
        can_pitch_count: data.can_pitch_count,
        can_plate_umpire: data.can_plate_umpire,
        can_base_umpire: data.can_base_umpire,
        responded_by: data.user_id,
        responded_at: new Date().toISOString(),
      })
      .eq("id", existing.id)
      .select()
      .single();
    if (error) throw error;
    return attendance as EventAttendance;
  } else {
    const { data: attendance, error } = await supabase
      .from("event_attendances")
      .insert({
        ...data,
        responded_by: data.user_id,
        responded_at: new Date().toISOString(),
      })
      .select()
      .single();
    if (error) throw error;
    return attendance as EventAttendance;
  }
}

/**
 * 家族（同じ選手に紐づく他の保護者）の一覧を取得する（重複排除・表示名順）
 *
 * 現在のチームで自分と同じ player_id を user_children で共有している在籍中のユーザー（自分は除く）。
 */
export async function getFamilyGuardians(userId: string, teamId: string): Promise<FamilyGuardian[]> {
  // 自分の子供は画面をまたいで共有する（my-data.ts）
  const myPlayerIds = await getMyChildPlayerIds(userId, teamId);
  if (myPlayerIds.length === 0) return [];

  const { data: linkRows, error: linkError } = await supabase
    .from("user_children")
    .select("user_id, player_id")
    .eq("team_id", teamId)
    .in("player_id", myPlayerIds);
  if (linkError) throw linkError;
  const links = (linkRows ?? []) as { user_id: string; player_id: string | null }[];
  const candidateIds = [...new Set(links.map((l) => l.user_id))];

  const [{ data: memberRows, error: memberError }, { data: userRows, error: userError }] =
    await Promise.all([
      supabase
        .from("team_members")
        .select("user_id")
        .eq("team_id", teamId)
        .eq("is_active", true)
        .in("user_id", candidateIds),
      supabase.from("users").select("id, display_name").in("id", candidateIds),
    ]);
  if (memberError) throw memberError;
  if (userError) throw userError;

  return pickFamilyGuardians({
    userId,
    links,
    activeUserIds: new Set(((memberRows ?? []) as { user_id: string }[]).map((m) => m.user_id)),
    displayNames: new Map(
      ((userRows ?? []) as { id: string; display_name: string | null }[]).map((u) => [
        u.id,
        u.display_name ?? "",
      ])
    ),
  });
}

/** 家族分の出欠が既に回答済み（保護者行が既に存在する）ときのエラー */
export class FamilyAttendanceAlreadyAnsweredError extends Error {
  readonly userId: string;

  constructor(userId: string) {
    super("ご家族の出欠は既に回答済みです");
    this.name = "FamilyAttendanceAlreadyAnsweredError";
    this.userId = userId;
  }
}

/** UNIQUE 制約違反（PostgreSQL のエラーコード 23505） */
const UNIQUE_VIOLATION_CODE = "23505";

/**
 * 出欠登録（家族〔同じ選手に紐づく他の保護者〕分の代理入力）
 *
 * 家族本人の保護者行（user_id = 家族, player_id なし）を INSERT のみで登録する。
 * 家族が回答済みの行は上書きしない（UPDATE は行わない。RLS の UPDATE ポリシーでも他の保護者の行は更新不可）。
 * 既に行がある場合（UNIQUE 違反）は FamilyAttendanceAlreadyAnsweredError を throw する。
 */
export async function insertFamilyAttendance(data: {
  event_id: string;
  team_id: string;
  /** 家族のユーザー ID */
  user_id: string;
  /** 入力した本人のユーザー ID */
  responded_by: string;
  status: string;
  note?: string;
  can_help_setup: boolean;
  can_score: boolean;
  can_first_aid: boolean;
  can_pitch_count: boolean;
}) {
  const { data: attendance, error } = await supabase
    .from("event_attendances")
    .insert({
      ...data,
      player_id: null,
      responded_at: new Date().toISOString(),
    })
    .select()
    .single();
  if (error) {
    if (error.code === UNIQUE_VIOLATION_CODE) {
      throw new FamilyAttendanceAlreadyAnsweredError(data.user_id);
    }
    throw error;
  }
  return attendance as EventAttendance;
}

/**
 * イベントごとの「父」の人数を数える（カレンダー用）
 *
 * 父の人数 = そのイベントに「参加」と回答した保護者（player_id なし・user_id ありの行）のうち、
 * そのチームの user_children.relationship = '父' の行を持つ人を user_id で重複なしに数えた人数。
 * ロール（permission_group）や在籍状態では除外しないため、監督・コーチの父も数える。
 * 予定詳細・参加者リストも同じ数え方（event-attendance-summary.ts）で、同じイベントの父の人数を一致させる。
 * user_children は全イベント分の user_id をまとめて 1 回だけ引く（イベント数に比例して増やさない。
 * 対象者がいなければ引かない）。
 * 戻り値は「参加」した保護者が 1 人以上いるイベントだけをキーに持つ（キーがないイベントは 0 人として扱う）。
 */
async function countFathersByEvent(
  teamId: string,
  rows: readonly FatherCountAttendanceRow[]
): Promise<Map<string, number>> {
  const parentUserIdsByEvent = collectAttendingParentUserIdsByEvent(rows);
  const allUserIds = new Set<string>();
  for (const userIds of parentUserIdsByEvent.values()) {
    for (const userId of userIds) allUserIds.add(userId);
  }

  let fatherUserIds = new Set<string>();
  if (allUserIds.size > 0) {
    const { data, error } = await supabase
      .from("user_children")
      .select("user_id")
      .eq("team_id", teamId)
      .eq("relationship", "父")
      .in("user_id", [...allUserIds]);
    if (error) throw error;
    fatherUserIds = new Set(((data ?? []) as { user_id: string }[]).map((r) => r.user_id));
  }

  return tallyFathersByEvent(parentUserIdsByEvent, fatherUserIds);
}

/** カレンダー用のイベント別参加人数 */
export interface EventAttendanceCounts {
  /** 「参加」の選手数（同じ選手の行が複数あっても 1 人） */
  players: number;
  /** 「参加」の選手以外の回答行数（監督・コーチも含む） */
  parents: number;
  /**
   * 「参加」と回答した保護者（選手以外の回答者。parents と同じく監督・コーチも含む）のうち「父」の人数。
   * イベント詳細の fatherCount・参加者一覧の「うち父」と同じ数え方（event-attendance-summary.ts）
   */
  fathers: number;
}

/** カレンダー用の出欠の集計（参加人数と表示フィルタ用のイベント ID） */
export interface CalendarAttendance {
  counts: Record<string, EventAttendanceCounts>;
  /** 表示フィルタ「自分」: 自分自身（player_id なし）が「参加」と回答したイベント ID（親イベントの ID） */
  myEventIds: Set<string>;
  /** 表示フィルタ「子供」: 自分の子供が「参加」のイベント ID（親イベントの ID） */
  childrenEventIds: Set<string>;
}

/**
 * カレンダー用に、イベントごとの参加人数（部員・保護者・父）と表示フィルタ（自分 / 子供）用の
 * 「参加」イベント ID を一括取得する。
 *
 * クエリは event_attendances を 1 回（自分・子供の「参加」も同じ行から求める。summarizeCalendarAttendance）、
 * 父の照合用の user_children を全イベント分まとめて 1 回（「参加」した保護者がいる場合のみ。countFathersByEvent）。
 */
export async function getCalendarAttendance(
  teamId: string,
  eventIds: string[],
  userId: string,
  childPlayerIds: string[]
): Promise<CalendarAttendance> {
  if (eventIds.length === 0) {
    return { counts: {}, myEventIds: new Set(), childrenEventIds: new Set() };
  }

  const { data, error } = await supabase
    .from("event_attendances")
    .select("event_id, player_id, user_id, status")
    .in("event_id", eventIds)
    .in("status", [...ATTENDING_DB_STATUSES]);
  if (error) throw error;

  const rows = (data ?? []) as FatherCountAttendanceRow[];
  const summary = summarizeCalendarAttendance(rows, userId, childPlayerIds);

  const counts: Record<string, EventAttendanceCounts> = {};
  for (const [eventId, c] of Object.entries(summary.counts)) {
    counts[eventId] = { ...c, fathers: 0 };
  }
  // 父の人数（イベント詳細・参加者一覧と同じ数え方）
  const fathersByEvent = await countFathersByEvent(teamId, rows);
  for (const [eventId, fathers] of fathersByEvent) {
    if (counts[eventId]) counts[eventId].fathers = fathers;
  }
  return {
    counts,
    myEventIds: summary.myEventIds,
    childrenEventIds: summary.childrenEventIds,
  };
}

/**
 * 自分の子供一覧を取得（選手は id・名前・背番号）
 * 画面をまたいで共有する（my-data.ts。取得済みなら問い合わせない）
 */
export async function getMyChildren(userId: string, teamId: string) {
  const links = await getMyChildLinksInTeam(userId, teamId);
  return links.map((link) => ({
    id: link.id,
    user_id: link.user_id,
    player_id: link.player_id,
    team_id: link.team_id,
    relationship: link.relationship,
    created_at: link.created_at,
    players: link.players
      ? { id: link.players.id, name: link.players.name, number: link.players.number ?? null }
      : null,
  }));
}
