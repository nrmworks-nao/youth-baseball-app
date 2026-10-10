import { RRule } from "rrule";
import { supabase } from "@/lib/supabase/client";
import { stripExif } from "@/lib/utils/image-resize";
import { getJstStartOfToday } from "@/lib/utils/datetime";
import { ATTENDING_DB_STATUSES, isAttendingStatus } from "@/lib/utils/attendance-status";
import { pickFamilyGuardians, type FamilyGuardian } from "@/lib/utils/family-guardians";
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

/** イベント詳細取得 */
export async function getEvent(eventId: string) {
  const { data, error } = await supabase
    .from("events")
    .select("*")
    .eq("id", eventId)
    .single();
  if (error) throw error;
  return data as Event;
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
  const { data: myRows, error: myError } = await supabase
    .from("user_children")
    .select("player_id")
    .eq("user_id", userId)
    .eq("team_id", teamId);
  if (myError) throw myError;
  const myPlayerIds = [
    ...new Set(
      ((myRows ?? []) as { player_id: string | null }[])
        .map((r) => r.player_id)
        .filter((id): id is string => id !== null)
    ),
  ];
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

/** responded_at を比較用のミリ秒に変換する（未設定・不正値は 0） */
function respondedAtMs(value: string | null | undefined): number {
  if (!value) return 0;
  const ms = new Date(value).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

/**
 * 同じ選手（player_id）の回答行が複数ある場合、最新の行（responded_at が最も新しいもの）だけを残す。
 *
 * 選手1人につき1行が原則だが、保護者が2人以上いる選手で回答が別行になった場合に
 * 参加人数が二重にカウントされないよう、集計・一覧の直前で必ず通す。
 * 保護者自身の行（player_id なし）はそのまま残す。
 */
function dedupePlayerRows<T extends { player_id: string | null; responded_at?: string | null }>(
  rows: T[]
): T[] {
  const latestByPlayer = new Map<string, T>();
  for (const row of rows) {
    if (row.player_id === null) continue;
    const prev = latestByPlayer.get(row.player_id);
    if (!prev || respondedAtMs(row.responded_at) > respondedAtMs(prev.responded_at)) {
      latestByPlayer.set(row.player_id, row);
    }
  }
  return rows.filter(
    (row) => row.player_id === null || latestByPlayer.get(row.player_id) === row
  );
}

/** イベントの出欠一覧取得（分割クエリ：リレーション構文回避） */
export async function getAttendances(eventId: string) {
  // 1. event_attendances を取得（リレーションなし）
  const { data: attendances, error } = await supabase
    .from("event_attendances")
    .select("*")
    .eq("event_id", eventId);

  if (error) throw error;
  if (!attendances) return [];

  type AttendanceRow = {
    player_id: string | null;
    user_id: string | null;
    // 重複排除の比較にだけ使う（画面側の行型と互換を保つため任意）
    responded_at?: string | null;
    [key: string]: unknown;
  };

  type PlayerRow = {
    id: string;
    name: string;
    number: number | null;
    grade: number | null;
    card_photo_url: string | null;
  };
  type UserRow = { id: string; display_name: string; avatar_url: string | null };

  // 同じ選手の行が複数ある場合は最新の1件だけを一覧に出す
  const typedAttendances: AttendanceRow[] = dedupePlayerRows<AttendanceRow>(
    attendances as AttendanceRow[]
  );

  // 2. 関連する players を取得
  const playerIds = [...new Set(typedAttendances.map((a) => a.player_id).filter((id): id is string => id !== null))];
  let playersMap: Record<
    string,
    { name: string; number: number | null; grade: number | null; card_photo_url: string | null }
  > = {};
  if (playerIds.length > 0) {
    const { data: players } = await supabase
      .from("players")
      .select("id, name, number, grade, card_photo_url")
      .in("id", playerIds);
    if (players) {
      playersMap = Object.fromEntries(
        (players as PlayerRow[]).map((p) => [
          p.id,
          { name: p.name, number: p.number, grade: p.grade, card_photo_url: p.card_photo_url },
        ])
      );
    }
  }

  // 3. 関連する users を取得
  const userIds = [...new Set(typedAttendances.map((a) => a.user_id).filter((id): id is string => id !== null))];
  let usersMap: Record<string, { display_name: string; avatar_url: string | null }> = {};
  if (userIds.length > 0) {
    const { data: users } = await supabase
      .from("users")
      .select("id, display_name, avatar_url")
      .in("id", userIds);
    if (users) {
      usersMap = Object.fromEntries(
        (users as UserRow[]).map((u) => [u.id, { display_name: u.display_name, avatar_url: u.avatar_url }])
      );
    }
  }

  // 4. マージ
  return typedAttendances.map((a) => ({
    ...a,
    players: a.player_id ? playersMap[a.player_id] || null : null,
    users: a.user_id ? usersMap[a.user_id] || null : null,
  }));
}

/** 出欠集計で「監督・コーチ」に分類する permission_group */
const COACH_PERMISSION_GROUPS: ReadonlySet<string> = new Set(["director", "coach"]);

/** 出欠行の区分（選手 / 監督・コーチ / 保護者） */
type AttendanceGroupKey = "players" | "coaches" | "parents";

/**
 * 出欠行を区分に振り分ける
 *
 * player_id ありは選手。player_id なしは回答者（user_id）が在籍中の監督・コーチ
 * （coachUserIds）なら監督・コーチ、それ以外は保護者（会長・会計等の役職者も含む）。
 */
function classifyAttendanceRow(
  row: { player_id: string | null; user_id: string | null },
  coachUserIds: ReadonlySet<string>
): AttendanceGroupKey {
  if (row.player_id !== null) return "players";
  if (row.user_id !== null && coachUserIds.has(row.user_id)) return "coaches";
  return "parents";
}

/** 父の人数の集計に使う出欠行（event_attendances の列の一部） */
export interface FatherCountAttendanceRow {
  event_id: string;
  player_id: string | null;
  user_id: string | null;
  status: string;
}

/**
 * 保護者自身が「参加」と回答した人の user_id を、イベント別に重複なしで集める（父の人数の集計対象）
 *
 * 対象 = player_id なし・user_id あり・「参加」（isAttendingStatus）の行。
 * ロール（permission_group）や在籍状態では絞らないため、監督・コーチも含む。
 * 同じ人の行が同じイベントに複数あっても 1 人とする。
 */
function collectAttendingParentUserIdsByEvent(
  rows: readonly FatherCountAttendanceRow[]
): Map<string, Set<string>> {
  const userIdsByEvent = new Map<string, Set<string>>();
  for (const row of rows) {
    if (row.player_id !== null || row.user_id === null) continue;
    if (!isAttendingStatus(row.status)) continue;
    const userIds = userIdsByEvent.get(row.event_id) ?? new Set<string>();
    userIds.add(row.user_id);
    userIdsByEvent.set(row.event_id, userIds);
  }
  return userIdsByEvent;
}

/**
 * イベントごとの「父」の人数を数える（カレンダー・イベント詳細・参加者一覧の共通関数）
 *
 * 父の人数 = そのイベントに「参加」と回答した保護者（player_id なし・user_id ありの行）のうち、
 * そのチームの user_children.relationship = '父' の行を持つ人を user_id で重複なしに数えた人数。
 * ロール（permission_group）や在籍状態では除外しないため、監督・コーチの父も数える。
 * 3 画面ともこの関数から値を得て、同じイベントの父の人数を一致させる。
 * user_children は全イベント分の user_id をまとめて 1 回だけ引く（イベント数に比例して増やさない。
 * 対象者がいなければ引かない）。
 * 戻り値は「参加」した保護者が 1 人以上いるイベントだけをキーに持つ（キーがないイベントは 0 人として扱う）。
 */
export async function countFathersByEvent(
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

  const fathersByEvent = new Map<string, number>();
  for (const [eventId, userIds] of parentUserIdsByEvent) {
    let fathers = 0;
    for (const userId of userIds) {
      if (fatherUserIds.has(userId)) fathers++;
    }
    fathersByEvent.set(eventId, fathers);
  }
  return fathersByEvent;
}

/** カレンダー用のイベント別参加人数 */
export interface EventAttendanceCounts {
  /** 「参加」の選手数（同じ選手の行が複数あっても 1 人） */
  players: number;
  /** 「参加」の選手以外の回答行数（監督・コーチも含む） */
  parents: number;
  /**
   * 「参加」と回答した保護者（選手以外の回答者。parents と同じく監督・コーチも含む）のうち「父」の人数。
   * countFathersByEvent で数えるため、イベント詳細の fatherCount・参加者一覧の「うち父」と同じ値になる
   */
  fathers: number;
}

/**
 * イベントごとの参加人数（部員・保護者・父）を一括取得する（カレンダー用）
 *
 * クエリは event_attendances を 1 回、父の照合用の user_children を全イベント分まとめて 1 回
 * （「参加」した保護者がいる場合のみ。countFathersByEvent）。
 */
export async function getEventAttendanceCounts(
  teamId: string,
  eventIds: string[]
): Promise<Record<string, EventAttendanceCounts>> {
  if (eventIds.length === 0) return {};

  const { data, error } = await supabase
    .from("event_attendances")
    .select("event_id, player_id, user_id, status")
    .in("event_id", eventIds)
    .in("status", [...ATTENDING_DB_STATUSES]);
  if (error) throw error;

  const rows = (data ?? []) as FatherCountAttendanceRow[];

  const counts: Record<string, EventAttendanceCounts> = {};
  // 同じ選手の回答行が複数あっても1人として数える（保護者が2人以上いる選手の二重カウント防止）
  const seenPlayers = new Set<string>();
  for (const row of rows) {
    if (!counts[row.event_id]) {
      counts[row.event_id] = { players: 0, parents: 0, fathers: 0 };
    }
    if (row.player_id) {
      const key = `${row.event_id}:${row.player_id}`;
      if (!seenPlayers.has(key)) {
        seenPlayers.add(key);
        counts[row.event_id].players++;
      }
    } else {
      counts[row.event_id].parents++;
    }
  }

  // 父の人数（イベント詳細・参加者一覧と同じ countFathersByEvent で数える）
  const fathersByEvent = await countFathersByEvent(teamId, rows);
  for (const [eventId, fathers] of fathersByEvent) {
    counts[eventId].fathers = fathers;
  }
  return counts;
}

/**
 * カレンダー表示フィルタ「自分」用: 自分が「参加」回答したイベント ID の集合
 *
 * 保護者自身の回答行（user_id = 自分 かつ player_id なし）だけを対象にする。
 * 保護者が子供の代理で回答した行（player_id あり）は含めない。
 * 出欠は繰り返しイベントでも元イベント（親）の ID で保存されるため、返す ID は親イベントの ID。
 */
export async function getMyAttendingEventIds(
  teamId: string,
  userId: string
): Promise<Set<string>> {
  const { data, error } = await supabase
    .from("event_attendances")
    .select("event_id")
    .eq("team_id", teamId)
    .eq("user_id", userId)
    .is("player_id", null)
    .in("status", [...ATTENDING_DB_STATUSES]);
  if (error) throw error;
  return new Set(((data ?? []) as { event_id: string }[]).map((r) => r.event_id));
}

/**
 * カレンダー表示フィルタ「子供」用: 指定した選手（自分の子供）が「参加」のイベント ID の集合
 *
 * playerIds が空（子供が紐づいていない）の場合は空集合を返す。
 */
export async function getChildrenAttendingEventIds(
  teamId: string,
  playerIds: string[]
): Promise<Set<string>> {
  if (playerIds.length === 0) return new Set();
  const { data, error } = await supabase
    .from("event_attendances")
    .select("event_id")
    .eq("team_id", teamId)
    .in("player_id", playerIds)
    .in("status", [...ATTENDING_DB_STATUSES]);
  if (error) throw error;
  return new Set(((data ?? []) as { event_id: string }[]).map((r) => r.event_id));
}

/** 出欠集計のグループ別（選手 / 監督・コーチ / 保護者）内訳 */
export interface AttendanceGroupCounts {
  attending: number;
  absent: number;
  undecided: number;
  noResponse: number;
  total: number;
}

/** イベント詳細画面用の出欠集計 */
export interface EventAttendanceSummary {
  players: AttendanceGroupCounts;
  /** 監督・コーチ（permission_group が director / coach のメンバー） */
  coaches: AttendanceGroupCounts;
  /** 保護者（監督・コーチ以外のメンバー。会長・会計等の役職者も含む） */
  parents: AttendanceGroupCounts;
  /**
   * 「参加」と回答した保護者（player_id なしの回答者）のうち「父」（user_children.relationship = '父'）の人数。
   * countFathersByEvent で数えるため、カレンダーの fathers・参加者一覧の「うち父」と同じ値になる。
   * 監督・コーチ区分の父も数えるため、parents.attending より多くなることがある
   */
  fatherCount: number;
  canHelpSetup: number;
  /** 役割チェック（「参加」回答者のうち各役割を担当可能な人数） */
  canScore: number;
  canFirstAid: number;
  canPitchCount: number;
  /** 練習試合の審判役割（「参加」回答者のうち各役割を担当可能な人数） */
  canPlateUmpire: number;
  canBaseUmpire: number;
  responded: number;
  totalMembers: number;
  responseRate: number | null;
}

/**
 * イベントの出欠集計を取得する（イベント詳細画面用）
 *
 * 選手（player_id あり）・監督・コーチ・保護者（player_id なし）を別々に集計する。
 * player_id なしの行は user_id で team_members を引き、permission_group が
 * director / coach なら監督・コーチ、それ以外は保護者に分類する。
 * 母数は選手 = アクティブな players、監督・コーチ / 保護者 = アクティブな team_members を
 * permission_group で振り分けた人数。
 * 未回答 = 各母数 - 各回答行数。準備OK・各役割は「参加」回答者のうち各フラグが true の人数。
 * 父の人数は上の区分によらず countFathersByEvent で数える（監督・コーチ区分の父も含む）。
 */
export async function getEventAttendanceSummary(
  eventId: string,
  teamId: string
): Promise<EventAttendanceSummary> {
  const [attRes, playersRes, membersRes] = await Promise.all([
    supabase
      .from("event_attendances")
      .select(
        "event_id, player_id, user_id, status, can_help_setup, can_score, can_first_aid, can_pitch_count, can_plate_umpire, can_base_umpire, responded_at"
      )
      .eq("event_id", eventId),
    supabase
      .from("players")
      .select("id", { count: "exact", head: true })
      .eq("team_id", teamId)
      .eq("is_active", true),
    supabase
      .from("team_members")
      .select("user_id, permission_group")
      .eq("team_id", teamId)
      .eq("is_active", true),
  ]);
  if (attRes.error) throw attRes.error;
  if (membersRes.error) throw membersRes.error;

  // 監督・コーチの user_id 集合と、区分ごとのメンバー母数
  const memberRows = (membersRes.data ?? []) as {
    user_id: string;
    permission_group: string;
  }[];
  const coachUserIds = new Set<string>();
  let coachMemberCount = 0;
  let parentMemberCount = 0;
  for (const m of memberRows) {
    if (COACH_PERMISSION_GROUPS.has(m.permission_group)) {
      coachUserIds.add(m.user_id);
      coachMemberCount++;
    } else {
      parentMemberCount++;
    }
  }

  // 同じ選手の行が複数ある場合は最新の回答だけを採用する
  const rows = dedupePlayerRows(
    (attRes.data ?? []) as {
      event_id: string;
      player_id: string | null;
      user_id: string | null;
      status: string;
      can_help_setup: boolean | null;
      can_score: boolean | null;
      can_first_aid: boolean | null;
      can_pitch_count: boolean | null;
      can_plate_umpire: boolean | null;
      can_base_umpire: boolean | null;
      responded_at: string | null;
    }[]
  );

  const emptyCounts = (): AttendanceGroupCounts => ({
    attending: 0,
    absent: 0,
    undecided: 0,
    noResponse: 0,
    total: 0,
  });
  const players = emptyCounts();
  const coaches = emptyCounts();
  const parents = emptyCounts();
  let canHelpSetup = 0;
  let canScore = 0;
  let canFirstAid = 0;
  let canPitchCount = 0;
  let canPlateUmpire = 0;
  let canBaseUmpire = 0;
  const groups: Record<AttendanceGroupKey, AttendanceGroupCounts> = {
    players,
    coaches,
    parents,
  };

  for (const row of rows) {
    const group = groups[classifyAttendanceRow(row, coachUserIds)];
    // 参加判定は attendance-status.ts に集約（present / attend / attending）
    if (isAttendingStatus(row.status)) {
      group.attending++;
      if (row.can_help_setup) canHelpSetup++;
      if (row.can_score) canScore++;
      if (row.can_first_aid) canFirstAid++;
      if (row.can_pitch_count) canPitchCount++;
      if (row.can_plate_umpire) canPlateUmpire++;
      if (row.can_base_umpire) canBaseUmpire++;
    } else if (row.status === "absent") {
      group.absent++;
    } else {
      group.undecided++;
    }
  }

  // 父の人数（カレンダー・参加者一覧と同じ countFathersByEvent で数える。監督・コーチ区分の父も含む）
  const fathersByEvent = await countFathersByEvent(teamId, rows);
  const fatherCount = fathersByEvent.get(eventId) ?? 0;

  const playersResponded = players.attending + players.absent + players.undecided;
  const coachesResponded = coaches.attending + coaches.absent + coaches.undecided;
  const parentsResponded = parents.attending + parents.absent + parents.undecided;
  players.total = playersRes.count ?? 0;
  coaches.total = coachMemberCount;
  parents.total = parentMemberCount;
  players.noResponse = Math.max(0, players.total - playersResponded);
  coaches.noResponse = Math.max(0, coaches.total - coachesResponded);
  parents.noResponse = Math.max(0, parents.total - parentsResponded);

  // 回答率の分母は選手・監督・コーチ・保護者の3区分の合計
  const totalMembers = players.total + coaches.total + parents.total;
  const responded = rows.length;
  const responseRate =
    totalMembers > 0 ? Math.round((responded / totalMembers) * 100) : null;

  return {
    players,
    coaches,
    parents,
    fatherCount,
    canHelpSetup,
    canScore,
    canFirstAid,
    canPitchCount,
    canPlateUmpire,
    canBaseUmpire,
    responded,
    totalMembers,
    responseRate,
  };
}

/**
 * 保護者の続柄（user_children.relationship）を user_id ごとに取得する（参加者一覧の続柄バッジ用）
 *
 * 複数の子がいる保護者でも続柄は 1 つとみなし、最初に見つかった値を採用する。
 * relationship が未設定の行は含めない。
 */
export async function getParentRelationships(
  teamId: string,
  userIds: string[]
): Promise<Map<string, string>> {
  const relationshipMap = new Map<string, string>();
  if (userIds.length === 0) return relationshipMap;
  const { data, error } = await supabase
    .from("user_children")
    .select("user_id, relationship")
    .eq("team_id", teamId)
    .in("user_id", userIds);
  if (error) throw error;
  for (const row of (data ?? []) as { user_id: string; relationship: string | null }[]) {
    if (row.relationship && !relationshipMap.has(row.user_id)) {
      relationshipMap.set(row.user_id, row.relationship);
    }
  }
  return relationshipMap;
}

/** 自分の子供一覧を取得（リレーション参照を使わない分割クエリ） */
export async function getMyChildren(userId: string, teamId: string) {
  const { data: childRows, error: childError } = await supabase
    .from("user_children")
    .select("*")
    .eq("user_id", userId)
    .eq("team_id", teamId);
  if (childError) throw childError;
  if (!childRows || childRows.length === 0) return [];

  type ChildRow = { player_id: string | null; [key: string]: unknown };
  type PlayerBasic = { id: string; name: string; number: number | null };

  const typedChildRows = childRows as ChildRow[];
  const playerIds = typedChildRows.map((c) => c.player_id).filter((id): id is string => id !== null);
  if (playerIds.length === 0) return typedChildRows.map((c) => ({ ...c, players: null }));

  const { data: players, error: playersError } = await supabase
    .from("players")
    .select("id, name, number")
    .in("id", playerIds);
  if (playersError) throw playersError;

  const playersMap: Record<string, { id: string; name: string; number: number | null }> = {};
  for (const p of (players as PlayerBasic[] | null) ?? []) {
    playersMap[p.id] = p;
  }

  return typedChildRows.map((c) => ({
    ...c,
    players: c.player_id ? playersMap[c.player_id] || null : null,
  }));
}
