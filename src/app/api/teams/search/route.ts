import { NextResponse } from "next/server";
import {
  createAdminClient,
  jsonError,
  resolveRequesterForRead,
} from "@/lib/supabase/api-auth";
import {
  TEAM_SEARCH_FILTER_MAX_LENGTH,
  TEAM_SEARCH_KEYWORD_MAX_LENGTH,
  TEAM_SEARCH_MAX_OFFSET,
  TEAM_SEARCH_PAGE_SIZE,
} from "@/lib/constants/team-search";
import {
  quoteFilterValue,
  toContainsPattern,
  toPrefixPattern,
} from "@/lib/utils/postgrest-filter";
import type { TeamSearchPage, TeamSearchResult } from "@/types";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** team_search_directory の行（20261005000004） */
interface DirectoryRow {
  id: string;
  team_id: string;
  introduction: string | null;
  home_ground: string | null;
  practice_schedule: string | null;
  member_count: number | null;
  name: string;
  region: string | null;
  league: string | null;
  logo_url: string | null;
}

const DIRECTORY_COLUMNS =
  "id, team_id, introduction, home_ground, practice_schedule, member_count, name, region, league, logo_url";

function toResult(row: DirectoryRow): TeamSearchResult {
  return {
    id: row.id,
    team_id: row.team_id,
    introduction: row.introduction ?? undefined,
    home_ground: row.home_ground ?? undefined,
    practice_schedule: row.practice_schedule ?? undefined,
    member_count: row.member_count ?? undefined,
    team: {
      id: row.team_id,
      name: row.name,
      region: row.region ?? undefined,
      league: row.league ?? undefined,
      logo_url: row.logo_url ?? undefined,
    },
  };
}

/**
 * 公開チーム検索（チーム検索画面・メッセージの宛先検索・練習試合の相手チーム選択）
 *
 * プロフィールを公開しているチームを、検索条件で絞り込んだうえで最大 TEAM_SEARCH_PAGE_SIZE 件返す。
 * 絞り込み・並べ替え・件数の制限はすべて DB 側（team_search_directory ビュー、service role）で行う。
 * 以前は公開チーム全件の ID を /api/teams/basic-info に渡しており、200件を超えると検索が動かなかった。
 *
 * クエリパラメータ（すべて省略可）
 * - keyword: チーム名・紹介文・ホームグラウンドの部分一致（大文字小文字を区別しない）
 * - region: 地域の前方一致（「栃木県」で「栃木県真岡市」も当たる）
 * - league: リーグの完全一致
 * - excludeTeamId: 結果から除くチーム（自チーム）
 * - offset: 取得開始位置（「もっと見る」で前回の nextOffset を渡す）
 *
 * 並び順はチーム名順（同名はチーム ID 順）で、ページをまたいでも順序が変わらないようにする。
 * 認証: Authorization ヘッダのトークン（ログイン必須。公開プロフィールはログインユーザーなら読める範囲）
 */
export async function GET(req: Request) {
  try {
    const admin = createAdminClient();
    const userId = await resolveRequesterForRead(admin, req);
    if (!userId) return jsonError("認証が必要です", 401);

    const params = new URL(req.url).searchParams;
    const keyword = (params.get("keyword") ?? "").trim();
    const region = (params.get("region") ?? "").trim();
    const league = (params.get("league") ?? "").trim();
    const excludeTeamId = (params.get("excludeTeamId") ?? "").trim();
    const offsetParam = params.get("offset") ?? "0";

    if (
      keyword.length > TEAM_SEARCH_KEYWORD_MAX_LENGTH ||
      region.length > TEAM_SEARCH_FILTER_MAX_LENGTH ||
      league.length > TEAM_SEARCH_FILTER_MAX_LENGTH ||
      (excludeTeamId !== "" && !UUID_REGEX.test(excludeTeamId)) ||
      !/^\d{1,5}$/.test(offsetParam)
    ) {
      return jsonError("検索条件が正しくありません", 400);
    }
    const offset = Number(offsetParam);
    if (offset > TEAM_SEARCH_MAX_OFFSET) {
      return jsonError("検索条件が正しくありません", 400);
    }

    let query = admin
      .from("team_search_directory")
      .select(DIRECTORY_COLUMNS, { count: "exact" });

    if (keyword) {
      // or() のフィルタ文字列に入れる値はダブルクォートで囲み、LIKE の特殊文字もエスケープする
      const pattern = quoteFilterValue(toContainsPattern(keyword));
      query = query.or(
        `name.ilike.${pattern},introduction.ilike.${pattern},home_ground.ilike.${pattern}`
      );
    }
    if (region) query = query.like("region", toPrefixPattern(region));
    if (league) query = query.eq("league", league);
    if (excludeTeamId) query = query.neq("team_id", excludeTeamId);

    const { data, count, error } = await query
      .order("name", { ascending: true })
      .order("team_id", { ascending: true })
      .range(offset, offset + TEAM_SEARCH_PAGE_SIZE - 1)
      .overrideTypes<DirectoryRow[], { merge: false }>();

    // 総数を超える開始位置（検索中に公開チームが減った等）は、続きなしとして扱う
    if (error && error.code === "PGRST103") {
      const empty: TeamSearchPage = {
        teams: [],
        total: count ?? 0,
        hasMore: false,
        nextOffset: null,
      };
      return NextResponse.json(empty);
    }
    if (error) throw error;

    const rows = data ?? [];
    const total = count ?? rows.length;
    const nextOffset = offset + rows.length;
    const hasMore = rows.length > 0 && nextOffset < total;
    const result: TeamSearchPage = {
      teams: rows.map(toResult),
      total,
      hasMore,
      nextOffset: hasMore ? nextOffset : null,
    };
    return NextResponse.json(result);
  } catch (err) {
    console.error("チーム検索エラー:", err);
    return jsonError("チームの検索に失敗しました", 500);
  }
}
