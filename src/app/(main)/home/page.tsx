"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import Image from "next/image";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { usePermission } from "@/hooks/usePermission";
import { getLatestPosts, getUnreadCount } from "@/lib/supabase/queries/posts";
import { getUpcomingEventsWithMeeting } from "@/lib/supabase/queries/events";
import {
  getInProgressGames,
  getRecentCompletedGames,
  getGameLineups,
  type GameSummary,
  type LiveGameSummary,
} from "@/lib/supabase/queries/games";
import { getPlayByPlays, getSubstitutions } from "@/lib/supabase/queries/scorebook-live";
import { buildLiveScoreboard, type LiveScoreboard } from "@/lib/scorebook/live-scoreboard";
import { LiveScoreboardCard } from "@/components/features/home/live-scoreboard-card";
import { getTeamPinnedProducts } from "@/lib/supabase/queries/shop";
import { filterVisiblePinnedProducts } from "@/lib/utils/shop-pinned-products";
import {
  getTeamChallenges,
  getMyChildrenActiveGoals,
  type MyChildGoal,
} from "@/lib/supabase/queries/kids";
import { supabase } from "@/lib/supabase/client";
import { formatJstDateShort, formatJstTime } from "@/lib/utils/datetime";
import { EVENT_TYPE_COLORS, isDayOff } from "@/lib/utils/event-types";
import { formatEventTimeRange } from "@/lib/utils/event-time";
import { EventTypeBadge } from "@/components/features/calendar/event-type-badge";
import { buildMapHref } from "@/lib/utils/map-link";
import { cn } from "@/lib/utils/cn";
import {
  getGameTypeLabel,
  getGameTypeVariant,
  GAME_RESULT_CONFIG,
} from "@/lib/constants/game-labels";
import type {
  PostPriority,
  LatestPost,
  VisibleTeamPinnedProduct,
  TeamChallenge,
} from "@/types";

const CATEGORY_CONFIG: Record<string, { label: string; className: string }> = {
  practice: { label: "練習", className: "bg-green-100 text-green-700" },
  game: { label: "試合", className: "bg-orange-100 text-orange-700" },
  admin: { label: "事務連絡", className: "bg-blue-100 text-blue-700" },
  accounting: { label: "会計", className: "bg-purple-100 text-purple-700" },
  other: { label: "その他", className: "bg-gray-100 text-gray-700" },
};

/**
 * 直近の予定の場所名・集合場所名（地図リンク）の見た目
 *
 * 青字・下線でリンクと分かるようにし、行（min-h 44px）の高さいっぱいに広げてタップしやすくする。
 * relative z-10 で行全体を覆う詳細リンク（after:absolute）より上に重ねる。
 * 長い名称でも 320px 幅に収まるよう、単語の途中でも折り返す。
 */
const MAP_NAME_LINK_CLASS =
  "relative z-10 flex min-w-0 items-center text-blue-600 underline underline-offset-2 [overflow-wrap:anywhere] hover:text-blue-700 focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500";

const PRIORITY_CONFIG: Record<
  PostPriority,
  { label: string; variant: "important" | "urgent" | "default" }
> = {
  normal: { label: "通常", variant: "default" },
  important: { label: "重要", variant: "important" },
  urgent: { label: "緊急", variant: "urgent" },
};

/** ライブスコアボードの自動更新間隔（公開ライブ速報ページと同じ30秒） */
const LIVE_REFRESH_INTERVAL_MS = 30000;

/** 進行中の試合とそのライブスコアボードの表示内容 */
interface LiveGameEntry {
  game: LiveGameSummary;
  /** プレー記録の取得・復元に失敗した場合は null（スコアのみ表示する） */
  board: LiveScoreboard | null;
}

/**
 * 進行中の各試合について、ライブ入力画面と同じ元データ（ラインナップ・プレー記録・選手交代）を
 * 並列取得し、ライブスコアボードの表示内容を組み立てる
 */
async function loadLiveGameEntries(games: LiveGameSummary[]): Promise<LiveGameEntry[]> {
  return Promise.all(
    games.map(async (game) => {
      try {
        const [lineups, plays, subs] = await Promise.all([
          getGameLineups(game.id),
          getPlayByPlays(game.id),
          getSubstitutions(game.id),
        ]);
        return { game, board: buildLiveScoreboard(game, lineups, plays, subs) };
      } catch {
        // 詳細の取得に失敗してもスコアだけは表示する
        return { game, board: null };
      }
    })
  );
}

function formatTimeOnly(dateStr: string) {
  return formatJstTime(dateStr);
}

/** 投稿日時を "M/D HH:MM" 形式にする（投稿詳細ページの formatDateTime と同等） */
function formatPostDateTime(dateStr: string) {
  const d = new Date(dateStr);
  return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours().toString().padStart(2, "0")}:${d.getMinutes().toString().padStart(2, "0")}`;
}

function formatPostDate(dateStr: string) {
  const diff = Date.now() - new Date(dateStr).getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 60) return `${minutes}分前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}時間前`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}日前`;
  const date = new Date(dateStr);
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

/** データ取得中に表示するスケルトン行（空メッセージのフラッシュ防止） */
function SkeletonRows({ count = 2 }: { count?: number }) {
  return (
    <>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex items-start gap-3 rounded-lg p-2" aria-hidden="true">
          <div className="h-10 w-10 rounded-lg bg-gray-100 animate-pulse" />
          <div className="flex-1 space-y-2">
            <div className="h-4 w-2/3 rounded bg-gray-100 animate-pulse" />
            <div className="h-3 w-1/3 rounded bg-gray-100 animate-pulse" />
          </div>
        </div>
      ))}
    </>
  );
}

export default function HomePage() {
  const { currentTeam, currentMembership, isLoading: teamLoading } = useCurrentTeam();
  const { canManageScorebook } = usePermission(
    currentMembership?.permission_group ?? null,
    currentMembership?.is_admin ?? false
  );
  const [latestPosts, setLatestPosts] = useState<LatestPost[]>([]);
  const [inProgressGames, setInProgressGames] = useState<LiveGameEntry[]>([]);
  const [recentGames, setRecentGames] = useState<GameSummary[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [upcomingEvents, setUpcomingEvents] = useState<
    Awaited<ReturnType<typeof getUpcomingEventsWithMeeting>>
  >([]);
  const [pinnedProducts, setPinnedProducts] = useState<VisibleTeamPinnedProduct[]>([]);
  const [teamChallenges, setTeamChallenges] = useState<TeamChallenge[]>([]);
  const [myChildGoals, setMyChildGoals] = useState<MyChildGoal[]>([]);
  const [dataLoaded, setDataLoaded] = useState(false);

  const fetchData = useCallback(async () => {
    if (!currentTeam) return;
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const [posts, count, events, pinned, challenges, myGoals, liveGames, completedGames] =
        await Promise.all([
          getLatestPosts(currentTeam.id, 3),
          getUnreadCount(currentTeam.id, user.id),
          getUpcomingEventsWithMeeting(currentTeam.id, 3),
          getTeamPinnedProducts(currentTeam.id),
          getTeamChallenges(currentTeam.id),
          getMyChildrenActiveGoals(user.id, currentTeam.id, 3),
          // 進行中の試合は取得後すぐに詳細（プレー記録など）も並列取得する
          getInProgressGames(currentTeam.id).then(loadLiveGameEntries),
          getRecentCompletedGames(currentTeam.id, 3),
        ]);
      setLatestPosts(posts);
      setInProgressGames(liveGames);
      setRecentGames(completedGames);
      setUnreadCount(count);
      setUpcomingEvents(events);
      // 非公開・取得できない商品のピン留めを除いてから先頭3件を表示する
      setPinnedProducts(filterVisiblePinnedProducts(pinned).slice(0, 3));
      setTeamChallenges(challenges);
      setMyChildGoals(myGoals);
    } catch {
      // ホーム画面ではエラーを静かに処理
    } finally {
      setDataLoaded(true);
    }
  }, [currentTeam]);

  useEffect(() => {
    if (!teamLoading && currentTeam) {
      fetchData();
    }
  }, [teamLoading, currentTeam, fetchData]);

  // 進行中の試合がある間は30秒ごとに再取得してスコアボードを自動更新する
  // （バックグラウンドのタブでは更新しない。試合が終了すると次回の取得で一覧から外れ、更新も止まる）
  const hasLiveGames = inProgressGames.length > 0;
  useEffect(() => {
    if (!hasLiveGames) return;
    const interval = setInterval(() => {
      if (document.visibilityState === "hidden") return;
      void fetchData();
    }, LIVE_REFRESH_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [hasLiveGames, fetchData]);

  return (
    <div className="space-y-6 p-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0 lg:p-6 2xl:grid-cols-3">
      {/* 進行中の試合（ある場合のみ、グリッド全幅で実況中継風のライブスコアボードを表示） */}
      {inProgressGames.map((entry) => (
        <LiveScoreboardCard
          key={entry.game.id}
          game={entry.game}
          board={entry.board}
          teamName={currentTeam?.name ?? "自チーム"}
          // ライブ入力はスコアブック管理権限が必要なため、権限がなければ試合詳細へ案内する
          canContinue={canManageScorebook()}
        />
      ))}

      {/* 直近の予定 */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle>直近の予定</CardTitle>
            <Link
              href="/calendar"
              className="text-xs font-medium text-green-600"
            >
              すべて見る
            </Link>
          </div>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {!dataLoaded ? (
              <SkeletonRows />
            ) : upcomingEvents.length === 0 ? (
              <p className="py-4 text-center text-sm text-gray-400">
                予定はありません
              </p>
            ) : (
              upcomingEvents.map((event) => {
                const colors = EVENT_TYPE_COLORS[event.event_type] || EVENT_TYPE_COLORS.other;
                const dayOff = isDayOff(event.event_type);
                return (
                  // 行全体は予定詳細へのリンク（タイトルのリンクを after で行全体に広げる）。
                  // 場所名・集合場所名の地図リンクはその上に重ねる（<a> の入れ子を避けるため）
                  <div
                    key={event.id}
                    className="relative flex items-start gap-3 rounded-lg p-2 transition-colors hover:bg-gray-50"
                  >
                    {/* アイコンの色はカレンダーの種別色（EVENT_TYPE_COLORS）に合わせる */}
                    <div
                      className={cn(
                        "mt-0.5 flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg",
                        colors.bg
                      )}
                    >
                      <svg
                        className={cn("h-5 w-5", colors.text)}
                        fill="none"
                        viewBox="0 0 24 24"
                        strokeWidth={1.5}
                        stroke="currentColor"
                        aria-hidden="true"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5"
                        />
                      </svg>
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <EventTypeBadge type={event.event_type} />
                        <Link
                          href={`/calendar/${event.id}`}
                          className="truncate text-sm font-medium text-gray-900 after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-green-500"
                        >
                          {event.title}
                        </Link>
                      </div>
                      <p className="mt-0.5 text-xs text-gray-500">
                        {/* 終日イベント（練習なし含む）は 00:00 を表示せず日付のみにする */}
                        {dayOff
                          ? formatJstDateShort(event.start_at)
                          : event.is_all_day
                            ? `${formatJstDateShort(event.start_at)}終日`
                            : `${formatJstDateShort(event.start_at)}${formatEventTimeRange(event.start_at, event.end_at)}`}
                      </p>
                      {/* 場所名・集合場所名は地図を開くリンク（行全体を覆う詳細リンクの上に relative z-10 で重ねる）。
                          タップしやすいよう行の高さを 44px 確保し、リンクはその高さいっぱいに広げる */}
                      {event.location && (
                        <p className="flex min-h-[44px] items-stretch text-xs">
                          <a
                            href={buildMapHref(event.location, event.location_map_url)}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`${event.title}の場所「${event.location}」の地図を開く（新しいタブ）`}
                            title="場所の地図を開く"
                            className={MAP_NAME_LINK_CLASS}
                          >
                            {event.location}
                          </a>
                        </p>
                      )}
                      {!dayOff && event.meeting_time && (
                        event.meeting_place ? (
                          <p className="flex min-h-[44px] items-stretch text-xs text-gray-400">
                            <span className="flex flex-shrink-0 items-center whitespace-pre">
                              {`集合 ${formatTimeOnly(event.meeting_time)} / `}
                            </span>
                            <a
                              href={buildMapHref(event.meeting_place, event.meeting_place_map_url)}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`${event.title}の集合場所「${event.meeting_place}」の地図を開く（新しいタブ）`}
                              title="集合場所の地図を開く"
                              className={MAP_NAME_LINK_CLASS}
                            >
                              {event.meeting_place}
                            </a>
                          </p>
                        ) : (
                          <p className="text-xs text-gray-400">
                            集合 {formatTimeOnly(event.meeting_time)}
                          </p>
                        )
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </CardContent>
      </Card>

      {/* 最新の連絡 */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CardTitle>最新の連絡</CardTitle>
              {unreadCount > 0 && (
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white">
                  {unreadCount}
                </span>
              )}
            </div>
            <Link
              href="/posts"
              className="text-xs font-medium text-green-600"
            >
              すべて見る
            </Link>
          </div>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {!dataLoaded ? (
              <SkeletonRows />
            ) : latestPosts.length === 0 ? (
              <p className="py-4 text-center text-sm text-gray-400">
                連絡はありません
              </p>
            ) : (
              latestPosts.map((post) => {
                const priorityCfg = PRIORITY_CONFIG[post.priority];
                const categoryCfg = CATEGORY_CONFIG[post.category] || CATEGORY_CONFIG.other;
                return (
                  <Link
                    key={post.id}
                    href={`/posts/${post.id}`}
                    className="flex items-start gap-3 rounded-lg p-2 transition-colors hover:bg-gray-50"
                  >
                    <div className="mt-0.5 flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg bg-orange-50">
                      <svg
                        className="h-5 w-5 text-orange-600"
                        fill="none"
                        viewBox="0 0 24 24"
                        strokeWidth={1.5}
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M21.75 6.75v10.5a2.25 2.25 0 0 1-2.25 2.25h-15a2.25 2.25 0 0 1-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0 0 19.5 4.5h-15a2.25 2.25 0 0 0-2.25 2.25m19.5 0v.243a2.25 2.25 0 0 1-1.07 1.916l-7.5 4.615a2.25 2.25 0 0 1-2.36 0L3.32 8.91a2.25 2.25 0 0 1-1.07-1.916V6.75"
                        />
                      </svg>
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {post.priority !== "normal" && (
                          <Badge variant={priorityCfg.variant}>{priorityCfg.label}</Badge>
                        )}
                        <span className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium ${categoryCfg.className}`}>
                          {categoryCfg.label}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-sm font-medium text-gray-900">
                        {post.title}
                      </p>
                      <p className="mt-0.5 text-xs text-gray-500">
                        {post.users?.display_name ?? "不明"} · {formatPostDateTime(post.created_at)}（{formatPostDate(post.created_at)}）
                      </p>
                    </div>
                  </Link>
                );
              })
            )}
          </div>
        </CardContent>
      </Card>

      {/* 最新の試合結果 */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle>最新の試合結果</CardTitle>
            <Link href="/games" className="text-xs font-medium text-green-600">
              すべて見る
            </Link>
          </div>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {!dataLoaded ? (
              <SkeletonRows />
            ) : recentGames.length === 0 ? (
              <p className="py-4 text-center text-sm text-gray-400">
                試合結果はありません
              </p>
            ) : (
              recentGames.map((game) => {
                const resultCfg = game.result ? GAME_RESULT_CONFIG[game.result] : null;
                return (
                  <Link
                    key={game.id}
                    href={`/games/${game.id}`}
                    className="flex min-h-[44px] items-center justify-between gap-3 rounded-lg p-2 transition-colors hover:bg-gray-50"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={getGameTypeVariant(game.game_type)}>
                          {getGameTypeLabel(game.game_type)}
                        </Badge>
                        <span className="text-xs text-gray-500">
                          {formatJstDateShort(game.game_date)}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-sm font-medium text-gray-900">
                        vs {game.opponent_name}
                      </p>
                    </div>
                    <div className="flex flex-shrink-0 items-center gap-2">
                      {resultCfg && (
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-bold ${resultCfg.bg} ${resultCfg.color}`}
                        >
                          {resultCfg.label}
                        </span>
                      )}
                      <span className="text-lg font-bold text-gray-900">
                        {game.score_team ?? "-"} - {game.score_opponent ?? "-"}
                      </span>
                      <svg
                        className="h-4 w-4 text-gray-400"
                        fill="none"
                        viewBox="0 0 24 24"
                        strokeWidth={2}
                        stroke="currentColor"
                        aria-hidden="true"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="m8.25 4.5 7.5 7.5-7.5 7.5"
                        />
                      </svg>
                    </div>
                  </Link>
                );
              })
            )}
          </div>
        </CardContent>
      </Card>

      {/* おすすめ商品 */}
      {pinnedProducts.length > 0 && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>おすすめ商品</CardTitle>
              <Link href="/shop" className="text-xs font-medium text-green-600">
                すべて見る
              </Link>
            </div>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {pinnedProducts.map((pin) => {
                const product = pin.product;
                const pinnerName = pin.pinner?.display_name ?? "メンバー";
                const imageUrl = product.images?.[0]?.image_url;
                return (
                  <Link
                    key={pin.id}
                    href={`/shop/${pin.product_id}`}
                    className="flex items-center gap-3 rounded-lg p-2 transition-colors hover:bg-gray-50"
                  >
                    <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-lg bg-gray-100 overflow-hidden">
                      {imageUrl ? (
                        <Image src={imageUrl} alt={product.name} width={48} height={48} className="h-full w-full object-cover" />
                      ) : (
                        <span className="text-xl" aria-hidden="true">🛍️</span>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="truncate text-sm font-medium text-gray-900">{product.name}</p>
                      <p className="text-xs text-gray-500">{pinnerName}さんおすすめ</p>
                      {pin.comment && (
                        <p className="truncate text-xs text-gray-400">&ldquo;{pin.comment}&rdquo;</p>
                      )}
                    </div>
                  </Link>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* マイチャレンジ（自分の子供の進行中目標、最大3件） */}
      {myChildGoals.length > 0 && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>マイチャレンジ</CardTitle>
              {myChildGoals[0]?.player && (
                <Link
                  href={`/kids/goals/${myChildGoals[0].player.id}`}
                  className="text-xs font-medium text-green-600"
                >
                  すべて見る
                </Link>
              )}
            </div>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {myChildGoals.map((goal) => {
                const target = Number(goal.target_value ?? 0);
                const current = Number(goal.current_value ?? 0);
                const hasProgress = target > 0;
                const percent = hasProgress
                  ? Math.min(Math.round((current / target) * 100), 100)
                  : 0;
                const deadlineStr = goal.deadline ?? null;
                return (
                  <div
                    key={goal.id}
                    className="rounded-lg border border-gray-100 bg-gray-50 p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        {goal.player && (
                          <p className="text-xs text-gray-500">
                            {goal.player.name}
                            <span className="ml-1 text-gray-400">
                              #{goal.player.number}
                            </span>
                          </p>
                        )}
                        <p className="mt-0.5 truncate text-sm font-medium text-gray-900">
                          {goal.title}
                        </p>
                      </div>
                      {deadlineStr && (
                        <span className="whitespace-nowrap text-[10px] text-gray-400">
                          〆{deadlineStr}
                        </span>
                      )}
                    </div>
                    {hasProgress && (
                      <div className="mt-2">
                        <div className="flex justify-between text-[10px] text-gray-500">
                          <span>
                            {current} / {target}
                          </span>
                          <span>{percent}%</span>
                        </div>
                        <div className="mt-0.5 h-2 overflow-hidden rounded-full bg-gray-200">
                          <div
                            className="h-full rounded-full bg-blue-500 transition-all"
                            style={{ width: `${percent}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* チームチャレンジ（アクティブな先頭1件のみ表示） */}
      {(() => {
        const activeChallenge = teamChallenges.find(
          (c) => c.current_value < c.target_value
        );
        if (!activeChallenge) return null;
        const ratio =
          activeChallenge.target_value > 0
            ? activeChallenge.current_value / activeChallenge.target_value
            : 0;
        const percent = Math.min(Math.round(ratio * 100), 100);
        return (
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle>チームチャレンジ</CardTitle>
                <Link
                  href="/kids/team-challenge"
                  className="text-xs font-medium text-green-600"
                >
                  すべて見る
                </Link>
              </div>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-gray-700">{activeChallenge.title}</p>
              <div className="mt-3">
                <div className="flex justify-between text-xs text-gray-500">
                  <span>
                    {activeChallenge.current_value} / {activeChallenge.target_value}
                  </span>
                  <span>{percent}%</span>
                </div>
                <div className="mt-1 h-3 overflow-hidden rounded-full bg-gray-200">
                  <div
                    className="h-full rounded-full bg-green-500 transition-all"
                    style={{ width: `${percent}%` }}
                  />
                </div>
              </div>
            </CardContent>
          </Card>
        );
      })()}

    </div>
  );
}
