import { supabase } from "@/lib/supabase/client";
import { TEAM_BASIC_INFO_MAX_IDS } from "@/lib/constants/team-search";
import { byGameDateTimeDesc, compareStringDesc } from "@/lib/utils/game-order";
import type {
  TeamProfile,
  TeamBasicInfo,
  TeamSearchPage,
  TeamSearchResult,
  WithTeamNames,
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

  const accessToken = await getAccessToken();

  // API の上限（TEAM_BASIC_INFO_MAX_IDS 件）を超える場合は分けて問い合わせる
  const chunks: string[][] = [];
  for (let i = 0; i < uniqueIds.length; i += TEAM_BASIC_INFO_MAX_IDS) {
    chunks.push(uniqueIds.slice(i, i + TEAM_BASIC_INFO_MAX_IDS));
  }
  const results = await Promise.all(
    chunks.map((ids) => fetchTeamBasicInfoChunk(ids, accessToken))
  );
  for (const teams of results) {
    for (const t of teams) map.set(t.id, t);
  }
  return map;
}

/**
 * 他チーム1件の基本情報（練習試合の申し込みで、相手チームを指定して開いたときの表示用）。
 * 公開プロフィール・やり取りのある相手・所属チームでなければ null
 */
export async function getTeamBasicInfo(teamId: string): Promise<TeamBasicInfo | null> {
  const teams = await fetchTeamBasicInfo([teamId]);
  return teams.get(teamId) ?? null;
}

/** ログイン中のアクセストークン（サーバー API の認証に使う） */
async function getAccessToken(): Promise<string> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error("ログインが必要です");
  return session.access_token;
}

/** /api/teams/basic-info を1回呼ぶ（teamIds は TEAM_BASIC_INFO_MAX_IDS 件以下） */
async function fetchTeamBasicInfoChunk(
  teamIds: string[],
  accessToken: string
): Promise<TeamBasicInfo[]> {
  const res = await fetch("/api/teams/basic-info", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ teamIds }),
  });
  if (!res.ok) throw new Error("チーム情報の取得に失敗しました");
  const json: unknown = await res.json();
  const teams =
    typeof json === "object" && json !== null
      ? (json as { teams?: unknown }).teams
      : undefined;
  if (!Array.isArray(teams)) throw new Error("チーム情報の取得に失敗しました");
  return teams.filter(isTeamBasicInfo);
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

/**
 * 他チームの基本情報を、失敗しても例外にせずに取得する（相手チーム名の表示用）。
 * 分けて問い合わせたうちの一部だけ失敗した場合は、取れた分を返して failed を true にする
 */
async function fetchTeamBasicInfoAllowingFailure(
  teamIds: string[]
): Promise<{ teams: Map<string, TeamBasicInfo>; failed: boolean }> {
  const teams = new Map<string, TeamBasicInfo>();
  const uniqueIds = Array.from(new Set(teamIds));
  if (uniqueIds.length === 0) return { teams, failed: false };

  let accessToken: string;
  try {
    accessToken = await getAccessToken();
  } catch {
    return { teams, failed: true };
  }

  const chunks: string[][] = [];
  for (let i = 0; i < uniqueIds.length; i += TEAM_BASIC_INFO_MAX_IDS) {
    chunks.push(uniqueIds.slice(i, i + TEAM_BASIC_INFO_MAX_IDS));
  }
  const results = await Promise.allSettled(
    chunks.map((ids) => fetchTeamBasicInfoChunk(ids, accessToken))
  );
  let failed = false;
  for (const result of results) {
    if (result.status === "rejected") {
      failed = true;
      continue;
    }
    for (const t of result.value) teams.set(t.id, t);
  }
  return { teams, failed };
}

/**
 * メッセージ・練習試合の行に、送り手・受け手のチーム名（from_team / to_team）を付ける
 *
 * チーム名の取得に失敗しても一覧の表示は止めない（行はそのまま返し、teamNamesFailed を true にする）。
 * 画面はチーム名だけを再取得できるよう、この関数を取得済みの行に対してもう一度呼ぶ（reloadTeamNames）
 */
async function attachTeamNames<
  T extends {
    from_team_id: string;
    to_team_id: string;
    from_team?: { name: string };
    to_team?: { name: string };
  }
>(rows: T[]): Promise<WithTeamNames<T>> {
  const { teams, failed } = await fetchTeamBasicInfoAllowingFailure(
    rows.flatMap((r) => [r.from_team_id, r.to_team_id])
  );
  return {
    rows: rows.map((r) => {
      const fromTeam = teams.get(r.from_team_id);
      const toTeam = teams.get(r.to_team_id);
      return {
        ...r,
        from_team: fromTeam ? { name: fromTeam.name } : undefined,
        to_team: toTeam ? { name: toTeam.name } : undefined,
      };
    }),
    teamNamesFailed: failed,
  };
}

/**
 * 取得済みのメッセージ・練習試合の一覧に、チーム名だけを付け直す（「再読み込み」ボタン用）。
 * 一覧本体は取り直さない
 */
export async function reloadTeamNames<
  T extends {
    from_team_id: string;
    to_team_id: string;
    from_team?: { name: string };
    to_team?: { name: string };
  }
>(rows: T[]): Promise<WithTeamNames<T>> {
  return attachTeamNames(rows);
}

// === チームプロフィール ===

/**
 * 公開チーム検索（サーバー API /api/teams/search 経由）
 *
 * 絞り込み（キーワード・地域・リーグ）と件数の制限はサーバー側で行い、1回に最大 TEAM_SEARCH_PAGE_SIZE 件を返す。
 * 続きは戻り値の nextOffset を offset に渡して取得する（「もっと見る」）。
 * 以前は公開チーム全件の ID を /api/teams/basic-info に渡していたため、200件を超えると検索が動かなかった
 */
export async function searchTeams(params?: {
  region?: string;
  league?: string;
  keyword?: string;
  excludeTeamId?: string;
  offset?: number;
}): Promise<TeamSearchPage> {
  const accessToken = await getAccessToken();

  const query = new URLSearchParams();
  if (params?.keyword) query.set("keyword", params.keyword);
  if (params?.region) query.set("region", params.region);
  if (params?.league) query.set("league", params.league);
  if (params?.excludeTeamId) query.set("excludeTeamId", params.excludeTeamId);
  if (params?.offset) query.set("offset", String(params.offset));

  const res = await fetch(`/api/teams/search?${query.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error("チームの検索に失敗しました");
  const json: unknown = await res.json();
  if (!isTeamSearchPage(json)) throw new Error("チームの検索に失敗しました");
  return json;
}

function isTeamSearchResult(value: unknown): value is TeamSearchResult {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.id === "string" &&
    typeof row.team_id === "string" &&
    isTeamBasicInfo(row.team)
  );
}

function isTeamSearchPage(value: unknown): value is TeamSearchPage {
  if (typeof value !== "object" || value === null) return false;
  const page = value as Record<string, unknown>;
  return (
    Array.isArray(page.teams) &&
    page.teams.every(isTeamSearchResult) &&
    typeof page.total === "number" &&
    typeof page.hasMore === "boolean" &&
    (page.nextOffset === null || typeof page.nextOffset === "number")
  );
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

/**
 * メッセージ一覧取得（自チーム関連）
 * 一覧本体の取得に失敗したら例外。相手チーム名の取得に失敗しても一覧は返す（teamNamesFailed）
 */
export async function getInterTeamMessages(
  teamId: string
): Promise<WithTeamNames<InterTeamMessage>> {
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

/**
 * 練習試合申込一覧
 * 一覧本体の取得に失敗したら例外。相手チーム名の取得に失敗しても一覧は返す（teamNamesFailed）
 */
export async function getMatchRequests(
  teamId: string
): Promise<WithTeamNames<MatchRequest>> {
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

/** 対戦成績の行（紐づく試合の開始時間を結合。試合なし・試合が見えない場合の埋め込みは null） */
type HeadToHeadRecordWithGameTime = HeadToHeadRecord & {
  games: { start_time: string | null } | null;
};

/**
 * 対戦成績の並び順: 試合日の降順 → 同日内は紐づく試合の開始時間の降順（開始時間なし・試合なしは同日の末尾）
 * → 登録日時の降順。試合日は head_to_head_records.game_date を使う（game_id は任意のため）
 */
const compareHeadToHeadByDateTimeDesc = byGameDateTimeDesc<HeadToHeadRecordWithGameTime>(
  (r) => ({ game_date: r.game_date, start_time: r.games?.start_time ?? null }),
  (a, b) => compareStringDesc(a.created_at, b.created_at)
);

/**
 * 対戦成績一覧
 * head_to_head_records は開始時間の列を持たないため、game_id（games への外部キー）で試合の開始時間を結合し、
 * 取得後に並べ替える（埋め込み側の列での order は親行を並べないため）。件数の上限は掛けていない。
 */
export async function getHeadToHeadRecords(teamId: string): Promise<HeadToHeadRecord[]> {
  const { data, error } = await supabase
    .from("head_to_head_records")
    .select("*, games!game_id(start_time)")
    .eq("team_id", teamId);
  if (error) throw error;
  // 戻り値は HeadToHeadRecord として扱う（並べ替えに使った games は余分なプロパティとして残る）
  return [...(data as HeadToHeadRecordWithGameTime[])].sort(compareHeadToHeadByDateTimeDesc);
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
