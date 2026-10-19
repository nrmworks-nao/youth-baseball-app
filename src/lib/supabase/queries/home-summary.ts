import { supabase } from "@/lib/supabase/client";
import { getJstStartOfToday } from "@/lib/utils/datetime";
import { normalizeInningScores } from "@/lib/utils/inning-scores";
import { isAppPost } from "@/lib/utils/post-category";
import {
  toPlayByPlays,
  toSubstitutions,
} from "@/lib/supabase/queries/scorebook-live";
import {
  toVisibleTeamPinnedProducts,
  type PinnedProductRow,
} from "@/lib/supabase/queries/shop";
import type {
  GameSummary,
  LiveGameSummary,
} from "@/lib/supabase/queries/games";
import type { MyChildGoal } from "@/lib/supabase/queries/kids";
import type { PlayByPlay, Substitution } from "@/types/scorebook";
import type {
  GameLineup,
  LatestPost,
  PostPriority,
  TeamChallenge,
  VisibleTeamPinnedProduct,
} from "@/types";

/**
 * ホーム画面（/home）の表示に使うデータを、Postgres 関数 get_home_summary
 * （20261020000001_get_home_summary.sql、SECURITY INVOKER）で 1 回のリクエストで取得する。
 *
 * 以前は最新の連絡・直近の予定・進行中の試合（試合ごとのラインナップ・プレー記録・選手交代）・
 * 最近の試合結果・おすすめ商品・チームチャレンジ・自分の子供の目標を別々に取得していた。
 * 取得条件・並び順は以前の各クエリ（getLatestPosts / getUpcomingEventsWithMeeting / getInProgressGames /
 * getRecentCompletedGames / getTeamPinnedProducts / getTeamChallenges / getMyChildrenActiveGoals）と同じで、
 * 画面用の形への変換もそれらと同じ関数で行う。連絡の未読件数はレイアウトの値を使う（useUnreadPostCount）。
 */

/** ホーム画面の直近の予定（集合情報つき） */
export interface HomeUpcomingEvent {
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
}

/** 進行中の試合と、ライブスコアボードの組み立てに使う元データ（ライブ入力画面と同じもの） */
export interface HomeLiveGame {
  game: LiveGameSummary;
  lineups: GameLineup[];
  plays: PlayByPlay[];
  subs: Substitution[];
}

export interface HomeSummary {
  latestPosts: LatestPost[];
  upcomingEvents: HomeUpcomingEvent[];
  liveGames: HomeLiveGame[];
  recentGames: GameSummary[];
  /** 表示できるピン留め（全件。表示件数の絞り込みは画面側） */
  pinnedProducts: VisibleTeamPinnedProduct[];
  teamChallenges: TeamChallenge[];
  myChildGoals: MyChildGoal[];
}

/** get_home_summary の戻り値（jsonb） */
interface HomeSummaryResponse {
  latest_posts: {
    id: string;
    title: string;
    priority: PostPriority;
    category: string;
    created_at: string;
    author_id: string;
    author: { display_name: string; avatar_url: string | null } | null;
  }[];
  upcoming_events: HomeUpcomingEvent[];
  in_progress_games: (Omit<LiveGameSummary, "inning_scores"> & {
    inning_scores: unknown;
    lineups: GameLineup[];
    plays: unknown[];
    subs: unknown[];
  })[];
  recent_games: GameSummary[];
  pinned_products: PinnedProductRow[];
  team_challenges: TeamChallenge[];
  my_child_goals: MyChildGoal[];
}

/** get_home_summary の戻り値から画面で使う形を作る */
export function toHomeSummary(response: HomeSummaryResponse): HomeSummary {
  return {
    // アプリからの連絡は投稿者を画面に出さない（getLatestPosts と同じ）
    latestPosts: response.latest_posts.map((p) => ({
      id: p.id,
      title: p.title,
      priority: p.priority,
      category: p.category,
      created_at: p.created_at,
      users: (!isAppPost(p.category) && p.author) || null,
    })),
    upcomingEvents: response.upcoming_events,
    liveGames: response.in_progress_games.map(
      ({ lineups, plays, subs, ...game }) => ({
        // inning_scores は旧形式（オブジェクト）が混在するため取得境界で正規化する（getInProgressGames と同じ）
        game: {
          ...game,
          inning_scores: normalizeInningScores(game.inning_scores),
        },
        lineups,
        plays: toPlayByPlays(plays),
        subs: toSubstitutions(subs),
      })
    ),
    recentGames: response.recent_games,
    pinnedProducts: toVisibleTeamPinnedProducts(response.pinned_products),
    teamChallenges: response.team_challenges,
    myChildGoals: response.my_child_goals,
  };
}

/** ホーム画面のデータを取得する（最新の連絡・直近の予定・試合結果・自分の子供の目標は各 3 件） */
export async function getHomeSummary(teamId: string): Promise<HomeSummary> {
  const { data, error } = await supabase.rpc("get_home_summary", {
    p_team_id: teamId,
    // 直近の予定は JST の今日 0:00 以降（開始時刻を過ぎた今日の予定も含む）
    p_today_start: getJstStartOfToday().toISOString(),
    p_post_limit: 3,
    p_event_limit: 3,
    p_game_limit: 3,
    p_goal_limit: 3,
  });
  if (error) throw error;
  return toHomeSummary(data as HomeSummaryResponse);
}
