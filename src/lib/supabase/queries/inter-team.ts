import { supabase } from "@/lib/supabase/client";
import type {
  TeamProfile,
  TeamBasicInfo,
  InterTeamMessage,
  MatchRequest,
  HeadToHeadRecord,
} from "@/types";

// === チームの基本情報 ===

/**
 * 他チームの基本情報（id・チーム名・地域・リーグ・ロゴ）をサーバー API 経由で取得する
 *
 * teams の SELECT ポリシーは所属チームのみのため、他チームはクライアントから直接読めない
 * （以前は誰でも全チームを読めるポリシーに頼っていたが、招待コードまで読めたため削除した）。
 * API は公開プロフィールのチーム・やり取りのある相手チーム・所属チームだけを返す
 */
async function fetchTeamBasicInfo(
  teamIds: string[]
): Promise<Map<string, TeamBasicInfo>> {
  const map = new Map<string, TeamBasicInfo>();
  const uniqueIds = Array.from(new Set(teamIds));
  if (uniqueIds.length === 0) return map;

  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error("ログインが必要です");

  const res = await fetch("/api/teams/basic-info", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({ teamIds: uniqueIds }),
  });
  if (!res.ok) throw new Error("チーム情報の取得に失敗しました");
  const json: unknown = await res.json();
  const teams =
    typeof json === "object" && json !== null
      ? (json as { teams?: unknown }).teams
      : undefined;
  if (!Array.isArray(teams)) throw new Error("チーム情報の取得に失敗しました");
  for (const t of teams) {
    if (isTeamBasicInfo(t)) map.set(t.id, t);
  }
  return map;
}

function isTeamBasicInfo(value: unknown): value is TeamBasicInfo {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  const optionalString = (v: unknown) => v === undefined || typeof v === "string";
  return (
    typeof row.id === "string" &&
    typeof row.name === "string" &&
    optionalString(row.region) &&
    optionalString(row.league) &&
    optionalString(row.logo_url)
  );
}

/** メッセージ・練習試合の行に、送り手・受け手のチーム名（from_team / to_team）を付ける */
async function attachTeamNames<
  T extends {
    from_team_id: string;
    to_team_id: string;
    from_team?: { name: string };
    to_team?: { name: string };
  }
>(rows: T[]): Promise<T[]> {
  const teams = await fetchTeamBasicInfo(
    rows.flatMap((r) => [r.from_team_id, r.to_team_id])
  );
  return rows.map((r) => {
    const fromTeam = teams.get(r.from_team_id);
    const toTeam = teams.get(r.to_team_id);
    return {
      ...r,
      from_team: fromTeam ? { name: fromTeam.name } : undefined,
      to_team: toTeam ? { name: toTeam.name } : undefined,
    };
  });
}

// === チームプロフィール ===

/** 公開チーム検索（分割クエリパターン） */
export async function searchTeams(params?: {
  region?: string;
  league?: string;
  keyword?: string;
  excludeTeamId?: string;
}) {
  // 1. team_profiles から is_public = true のレコードを取得
  const { data: profiles, error: profilesError } = await supabase
    .from("team_profiles")
    .select("*")
    .eq("is_public", true);
  if (profilesError) throw profilesError;
  if (!profiles || profiles.length === 0) return [];

  // 2. team_id リストでチームの基本情報を取得（他チームの teams は RLS で読めないためサーバー API 経由）
  const teamIds = profiles.map((p) => p.team_id);
  const teamsMap = await fetchTeamBasicInfo(teamIds);

  // 4. JavaScript でマージ＆フィルタ
  let results: TeamProfile[] = profiles
    .map((p) => ({
      ...p,
      team: teamsMap.get(p.team_id) ?? undefined,
    }))
    .filter((p) => p.team !== undefined) as TeamProfile[];

  // 自チーム除外
  if (params?.excludeTeamId) {
    results = results.filter((p) => p.team_id !== params.excludeTeamId);
  }

  // キーワード検索: チーム名・紹介文・ホームグラウンドで部分一致
  if (params?.keyword) {
    const kw = params.keyword.toLowerCase();
    results = results.filter((p) => {
      const name = p.team?.name?.toLowerCase() ?? "";
      const intro = p.introduction?.toLowerCase() ?? "";
      const ground = p.home_ground?.toLowerCase() ?? "";
      return name.includes(kw) || intro.includes(kw) || ground.includes(kw);
    });
  }

  // 地域フィルタ: 前方一致（例: 「栃木県」で「栃木県真岡市」もヒット）
  if (params?.region) {
    results = results.filter((p) => p.team?.region?.startsWith(params.region!) ?? false);
  }

  // リーグフィルタ: 完全一致
  if (params?.league) {
    results = results.filter((p) => p.team?.league === params.league);
  }

  return results;
}

/** チームプロフィール取得（分割クエリパターン） */
export async function getTeamProfile(teamId: string) {
  const { data: profile, error: profileError } = await supabase
    .from("team_profiles")
    .select("*")
    .eq("team_id", teamId)
    .single();
  if (profileError) throw profileError;

  // 他チームの teams は RLS で読めないためサーバー API 経由で取得する
  const teams = await fetchTeamBasicInfo([teamId]);
  const team = teams.get(teamId);
  if (!team) throw new Error("チーム情報の取得に失敗しました");

  return { ...profile, team } as TeamProfile;
}

/** チームプロフィール作成/更新 */
export async function upsertTeamProfile(data: {
  team_id: string;
  introduction?: string;
  home_ground?: string;
  practice_schedule?: string;
  member_count?: number;
  founded_year?: number;
  contact_email?: string;
  website_url?: string;
  is_public?: boolean;
}) {
  const { data: profile, error } = await supabase
    .from("team_profiles")
    .upsert(data, { onConflict: "team_id" })
    .select()
    .single();
  if (error) throw error;
  return profile as TeamProfile;
}

// === チーム間メッセージ ===

/** メッセージ一覧取得（自チーム関連） */
export async function getInterTeamMessages(teamId: string) {
  const { data, error } = await supabase
    .from("inter_team_messages")
    .select("*, users!inter_team_messages_sender_id_fkey(display_name)")
    .or(`from_team_id.eq.${teamId},to_team_id.eq.${teamId}`)
    .is("parent_message_id", null)
    .order("created_at", { ascending: false });
  if (error) throw error;
  // 相手チームの teams は RLS で読めないため、チーム名はサーバー API 経由で付ける
  return attachTeamNames<InterTeamMessage>(data ?? []);
}

/** メッセージスレッド取得 */
export async function getMessageThread(parentMessageId: string) {
  const { data, error } = await supabase
    .from("inter_team_messages")
    .select("*, users!inter_team_messages_sender_id_fkey(display_name)")
    .or(`id.eq.${parentMessageId},parent_message_id.eq.${parentMessageId}`)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data as InterTeamMessage[];
}

/** メッセージ送信 */
export async function sendInterTeamMessage(data: {
  from_team_id: string;
  to_team_id: string;
  sender_id: string;
  subject: string;
  body: string;
  parent_message_id?: string;
}) {
  const { data: message, error } = await supabase
    .from("inter_team_messages")
    .insert(data)
    .select()
    .single();
  if (error) throw error;
  return message as InterTeamMessage;
}

/** メッセージ既読にする */
export async function markMessageAsRead(messageId: string) {
  const { error } = await supabase
    .from("inter_team_messages")
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq("id", messageId);
  if (error) throw error;
}

// === 練習試合 ===

/** 練習試合申込一覧 */
export async function getMatchRequests(teamId: string) {
  const { data, error } = await supabase
    .from("match_requests")
    .select("*, match_request_dates(*)")
    .or(`from_team_id.eq.${teamId},to_team_id.eq.${teamId}`)
    .order("created_at", { ascending: false });
  if (error) throw error;
  // 相手チームの teams は RLS で読めないため、チーム名はサーバー API 経由で付ける
  return attachTeamNames<MatchRequest>(data ?? []);
}

/** 練習試合申込作成 */
export async function createMatchRequest(data: {
  from_team_id: string;
  to_team_id: string;
  requested_by: string;
  message?: string;
  preferred_venue?: string;
  dates: { proposed_date: string; start_time?: string; end_time?: string }[];
}) {
  const { dates, ...requestData } = data;
  const { data: request, error } = await supabase
    .from("match_requests")
    .insert(requestData)
    .select()
    .single();
  if (error) throw error;

  if (dates.length > 0) {
    const datesData = dates.map((d) => ({
      ...d,
      match_request_id: request.id,
    }));
    const { error: datesError } = await supabase
      .from("match_request_dates")
      .insert(datesData);
    if (datesError) throw datesError;
  }

  return request as MatchRequest;
}

/** 練習試合ステータス更新 */
export async function updateMatchRequestStatus(
  requestId: string,
  status: string,
  respondedBy: string,
  selectedDateId?: string
) {
  const { error } = await supabase
    .from("match_requests")
    .update({
      status,
      responded_by: respondedBy,
      responded_at: new Date().toISOString(),
    })
    .eq("id", requestId);
  if (error) throw error;

  if (selectedDateId) {
    const { error: dateError } = await supabase
      .from("match_request_dates")
      .update({ is_selected: true })
      .eq("id", selectedDateId);
    if (dateError) throw dateError;
  }

  // 承認時は両チームのカレンダーにイベントを自動登録（失敗しても承認自体は成立させる）
  if (status === "accepted") {
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (session?.access_token) {
        const res = await fetch("/api/inter-team/calendar", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({ match_request_id: requestId }),
        });
        if (!res.ok) {
          console.error("カレンダー自動登録に失敗:", res.status);
        }
      }
    } catch (calendarError) {
      console.error("カレンダー自動登録の呼び出しに失敗しました:", calendarError);
    }
  }
}

// === お気に入りチーム ===

/** お気に入りチーム一覧取得（team_idの配列を返す） */
export async function getFavoriteTeams(
  userId: string
): Promise<string[]> {
  const { data, error } = await supabase
    .from("team_favorites")
    .select("team_id")
    .eq("user_id", userId);
  if (error) throw error;
  return (data ?? []).map((row) => row.team_id);
}

/** お気に入り追加 */
export async function addFavoriteTeam(
  userId: string,
  teamId: string
): Promise<void> {
  const { error } = await supabase
    .from("team_favorites")
    .upsert({ user_id: userId, team_id: teamId }, { onConflict: "user_id,team_id" });
  if (error) throw error;
}

/** お気に入り削除 */
export async function removeFavoriteTeam(
  userId: string,
  teamId: string
): Promise<void> {
  const { error } = await supabase
    .from("team_favorites")
    .delete()
    .eq("user_id", userId)
    .eq("team_id", teamId);
  if (error) throw error;
}

/** お気に入りチームのプロフィール取得（分割クエリパターン） */
export async function getFavoriteTeamProfiles(
  teamIds: string[]
): Promise<TeamProfile[]> {
  if (teamIds.length === 0) return [];

  const { data: profiles, error: profilesError } = await supabase
    .from("team_profiles")
    .select("*")
    .in("team_id", teamIds);
  if (profilesError) throw profilesError;
  if (!profiles || profiles.length === 0) return [];

  // 他チームの teams は RLS で読めないためサーバー API 経由で取得する
  const teamsMap = await fetchTeamBasicInfo(profiles.map((p) => p.team_id));

  return profiles
    .map((p) => ({
      ...p,
      team: teamsMap.get(p.team_id) ?? undefined,
    }))
    .filter((p) => p.team !== undefined) as TeamProfile[];
}

// === 対戦成績 ===

/** 対戦成績一覧 */
export async function getHeadToHeadRecords(teamId: string) {
  const { data, error } = await supabase
    .from("head_to_head_records")
    .select("*")
    .eq("team_id", teamId)
    .order("game_date", { ascending: false });
  if (error) throw error;
  return data as HeadToHeadRecord[];
}

/** 対戦成績作成 */
export async function createHeadToHeadRecord(data: {
  team_id: string;
  opponent_team_id?: string;
  opponent_name: string;
  game_id?: string;
  game_date: string;
  result: string;
  score_team?: number;
  score_opponent?: number;
  notes?: string;
}) {
  const { data: record, error } = await supabase
    .from("head_to_head_records")
    .insert(data)
    .select()
    .single();
  if (error) throw error;
  return record as HeadToHeadRecord;
}
