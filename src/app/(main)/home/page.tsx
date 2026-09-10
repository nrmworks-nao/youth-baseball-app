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
  type GameSummary,
} from "@/lib/supabase/queries/games";
import { getTeamPinnedProducts } from "@/lib/supabase/queries/shop";
import {
  getTeamChallenges,
  getMyChildrenActiveGoals,
  type MyChildGoal,
} from "@/lib/supabase/queries/kids";
import { supabase } from "@/lib/supabase/client";
import { formatJstDateShort, formatJstTime, formatTimeHm } from "@/lib/utils/datetime";
import { EVENT_TYPE_LABELS, isDayOff } from "@/lib/utils/event-types";
import {
  getGameTypeLabel,
  getGameTypeVariant,
  GAME_RESULT_CONFIG,
} from "@/lib/constants/game-labels";
import type {
  PostPriority,
  LatestPost,
  TeamPinnedProduct,
  TeamChallenge,
} from "@/types";

const CATEGORY_CONFIG: Record<string, { label: string; className: string }> = {
  practice: { label: "練習", className: "bg-green-100 text-green-700" },
  game: { label: "試合", className: "bg-orange-100 text-orange-700" },
  admin: { label: "事務連絡", className: "bg-blue-100 text-blue-700" },
  accounting: { label: "会計", className: "bg-purple-100 text-purple-700" },
  other: { label: "その他", className: "bg-gray-100 text-gray-700" },
};

const PRIORITY_CONFIG: Record<
  PostPriority,
  { label: string; variant: "important" | "urgent" | "default" }
> = {
  normal: { label: "通常", variant: "default" },
  important: { label: "重要", variant: "important" },
  urgent: { label: "緊急", variant: "urgent" },
};

function formatDate(dateStr: string) {
  return `${formatJstDateShort(dateStr)}${formatJstTime(dateStr)}`;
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

function EventTypeBadge({ type }: { type: string }) {
  const label = EVENT_TYPE_LABELS[type] || "その他";
  if (type === "game") return <Badge variant="game">{label}</Badge>;
  if (type === "practice") return <Badge variant="practice">{label}</Badge>;
  return <Badge>{label}</Badge>;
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
  const [inProgressGames, setInProgressGames] = useState<GameSummary[]>([]);
  const [recentGames, setRecentGames] = useState<GameSummary[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [upcomingEvents, setUpcomingEvents] = useState<{
    id: string;
    title: string;
    event_type: string;
    start_at: string;
    is_all_day: boolean;
    location: string | null;
    meeting_time: string | null;
    meeting_place: string | null;
  }[]>([]);
  const [pinnedProducts, setPinnedProducts] = useState<TeamPinnedProduct[]>([]);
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
          getInProgressGames(currentTeam.id),
          getRecentCompletedGames(currentTeam.id, 3),
        ]);
      setLatestPosts(posts);
      setInProgressGames(liveGames);
      setRecentGames(completedGames);
      setUnreadCount(count);
      setUpcomingEvents(events);
      setPinnedProducts(pinned.slice(0, 3));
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

  return (
    <div className="space-y-6 p-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0 lg:p-6 2xl:grid-cols-3">
      {/* 進行中の試合（ある場合のみ、グリッド全幅で目立たせる） */}
      {inProgressGames.length > 0 && (
        <Card className="border-green-300 lg:col-span-full">
          <CardHeader>
            <div className="flex items-center gap-2">
              <span
                className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-green-500"
                aria-hidden="true"
              />
              <CardTitle className="text-green-700">試合中</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {inProgressGames.map((game) => {
                // ライブ入力はスコアブック管理権限が必要なため、権限がなければ試合詳細へ案内する
                const canContinue = canManageScorebook();
                return (
                  <div
                    key={game.id}
                    className="rounded-lg border border-green-100 bg-green-50/50 p-3"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={getGameTypeVariant(game.game_type)}>
                        {getGameTypeLabel(game.game_type)}
                      </Badge>
                      <span className="text-xs text-gray-500">
                        {formatJstDateShort(game.game_date)}
                        {game.start_time && ` ${formatTimeHm(game.start_time)}`}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-sm font-medium text-gray-900">
                      {currentTeam?.name ?? "自チーム"} vs {game.opponent_name}
                    </p>
                    <div className="mt-1 flex items-center justify-center gap-3">
                      <span className="text-3xl font-bold text-gray-900">
                        {game.score_team ?? 0}
                      </span>
                      <span className="text-lg font-bold text-gray-400">-</span>
                      <span className="text-3xl font-bold text-gray-900">
                        {game.score_opponent ?? 0}
                      </span>
                    </div>
                    <Link
                      href={canContinue ? `/games/${game.id}/live` : `/games/${game.id}`}
                      className={`mt-2 flex min-h-[44px] w-full items-center justify-center rounded-lg text-sm font-bold transition-colors ${
                        canContinue
                          ? "bg-green-600 text-white hover:bg-green-700"
                          : "border border-green-600 bg-white text-green-700 hover:bg-green-50"
                      }`}
                    >
                      {canContinue ? "試合を続ける" : "試合詳細を見る"}
                    </Link>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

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
              upcomingEvents.map((event) => (
                <Link
                  key={event.id}
                  href={`/calendar/${event.id}`}
                  className="flex items-start gap-3 rounded-lg p-2 transition-colors hover:bg-gray-50"
                >
                  <div className="mt-0.5 flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg bg-green-50">
                    <svg
                      className="h-5 w-5 text-green-600"
                      fill="none"
                      viewBox="0 0 24 24"
                      strokeWidth={1.5}
                      stroke="currentColor"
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
                      <span className="truncate text-sm font-medium text-gray-900">
                        {event.title}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-gray-500">
                      {/* 終日イベント（練習なし含む）は 00:00 を表示せず日付のみにする */}
                      {isDayOff(event.event_type)
                        ? formatJstDateShort(event.start_at)
                        : event.is_all_day
                          ? `${formatJstDateShort(event.start_at)}終日`
                          : formatDate(event.start_at)}
                    </p>
                    {event.location && (
                      <p className="text-xs text-gray-400">{event.location}</p>
                    )}
                    {!isDayOff(event.event_type) && event.meeting_time && (
                      <p className="text-xs text-gray-400">
                        集合 {formatTimeOnly(event.meeting_time)}
                        {event.meeting_place && ` / ${event.meeting_place}`}
                      </p>
                    )}
                  </div>
                </Link>
              ))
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
                const imageUrl = product?.images?.[0]?.image_url;
                return (
                  <Link
                    key={pin.id}
                    href={`/shop/${pin.product_id}`}
                    className="flex items-center gap-3 rounded-lg p-2 transition-colors hover:bg-gray-50"
                  >
                    <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-lg bg-gray-100 overflow-hidden">
                      {imageUrl ? (
                        <Image src={imageUrl} alt={product?.name ?? ""} width={48} height={48} className="h-full w-full object-cover" />
                      ) : (
                        <span className="text-xl" aria-hidden="true">🛍️</span>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="truncate text-sm font-medium text-gray-900">{product?.name}</p>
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
