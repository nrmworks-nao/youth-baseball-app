"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { IntentPrefetchLink } from "@/components/ui/intent-prefetch-link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import {
  Home,
  Calendar,
  MessageSquare,
  Users,
  Trophy,
  Star,
  Camera,
  BarChart3,
  Wallet,
  ShoppingBag,
  Search,
  Settings,
  User,
  LogOut,
  TrendingUp,
  Bug,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { startRealtimeAwareRefresh } from "@/lib/utils/realtime-refresh";
import { ThemeProvider } from "@/components/theme-provider";
import { TeamTheme } from "@/components/team-theme";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { useAuthUser } from "@/hooks/useAuthUser";
import { PushSubscriptionSync } from "@/components/push-subscription-sync";
import { INTER_TEAM_PERMISSION_GROUPS, usePermission } from "@/hooks/usePermission";
import { ACCOUNTING_MANAGER_GROUPS, getRoleLabel } from "@/lib/utils/roles";
import type { PermissionGroup } from "@/types";
import {
  getUnreadCount,
  POSTS_READ_UPDATED_EVENT,
  subscribeToTeamPostChanges,
} from "@/lib/supabase/queries/posts";
import {
  getUnreadNotificationCount,
  NOTIFICATIONS_UPDATED_EVENT,
  subscribeToMyNotificationChanges,
} from "@/lib/supabase/queries/notifications";
import { supabase } from "@/lib/supabase/client";
import { getMyProfile, MY_PROFILE_UPDATED_EVENT } from "@/lib/supabase/my-data";
import { UnreadPostCountContext } from "@/hooks/useUnreadPostCount";
import {
  ONBOARDING_PATH,
  PENDING_APPROVAL_PATH,
  isMembershipStateRow,
  resolveMembershipDestination,
} from "@/lib/utils/invite-membership";

const TAB_ITEMS = [
  {
    href: "/home",
    label: "ホーム",
    icon: (active: boolean) => (
      <svg
        className={cn("h-6 w-6", active ? "text-primary" : "text-muted-foreground")}
        fill="none"
        viewBox="0 0 24 24"
        strokeWidth={1.5}
        stroke="currentColor"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="m2.25 12 8.954-8.955c.44-.439 1.152-.439 1.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75M8.25 21h8.25"
        />
      </svg>
    ),
  },
  {
    href: "/calendar",
    label: "カレンダー",
    icon: (active: boolean) => (
      <svg
        className={cn("h-6 w-6", active ? "text-primary" : "text-muted-foreground")}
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
    ),
  },
  {
    href: "/posts",
    label: "連絡",
    icon: (active: boolean) => (
      <svg
        className={cn("h-6 w-6", active ? "text-primary" : "text-muted-foreground")}
        fill="none"
        viewBox="0 0 24 24"
        strokeWidth={1.5}
        stroke="currentColor"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M8.625 12a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0H8.25m4.125 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0H12m4.125 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 0 1-2.555-.337A5.972 5.972 0 0 1 5.41 20.97a5.969 5.969 0 0 1-.474-.065 4.48 4.48 0 0 0 .978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25Z"
        />
      </svg>
    ),
  },
  {
    // メニューの「メンバー」（src/app/(main)/menu/page.tsx の MENU_ITEMS）と同じ遷移先。
    // メニュー側に表示条件がないため、フッターも全員に表示する
    href: "/members",
    label: "メンバー",
    icon: (active: boolean) => (
      <svg
        className={cn("h-6 w-6", active ? "text-primary" : "text-muted-foreground")}
        fill="none"
        viewBox="0 0 24 24"
        strokeWidth={1.5}
        stroke="currentColor"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 0 1 8.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0 1 11.964-3.07M12 6.375a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0Zm8.25 2.25a2.625 2.625 0 1 1-5.25 0 2.625 2.625 0 0 1 5.25 0Z"
        />
      </svg>
    ),
  },
  {
    href: "/menu",
    label: "メニュー",
    icon: (active: boolean) => (
      <svg
        className={cn("h-6 w-6", active ? "text-primary" : "text-muted-foreground")}
        fill="none"
        viewBox="0 0 24 24"
        strokeWidth={1.5}
        stroke="currentColor"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5"
        />
      </svg>
    ),
  },
];

type PermissionChecker = ReturnType<typeof usePermission>;

/**
 * PC 用サイドバーの項目。表示条件はメニュー（src/app/(main)/menu/page.tsx の MENU_ITEMS）と揃えること。
 * requiredPermissions と visible の両方を指定した場合は、両方を満たすときだけ表示する。
 */
const SIDEBAR_ITEMS: {
  href: string;
  label: string;
  icon: LucideIcon;
  iconColor: string;
  bgColor: string;
  /** 表示に必要な権限グループ（チーム管理者は常に表示。未指定 = 全員表示） */
  requiredPermissions?: PermissionGroup[];
  /** 権限グループの一覧で表せない表示条件（メニューと同じ usePermission の関数で判定する） */
  visible?: (permission: PermissionChecker) => boolean;
}[] = [
  { href: "/home", label: "ホーム", icon: Home, iconColor: "text-green-500", bgColor: "bg-green-50" },
  { href: "/calendar", label: "カレンダー", icon: Calendar, iconColor: "text-blue-500", bgColor: "bg-blue-50" },
  { href: "/posts", label: "連絡", icon: MessageSquare, iconColor: "text-orange-500", bgColor: "bg-orange-50" },
  { href: "/members", label: "メンバー", icon: Users, iconColor: "text-blue-500", bgColor: "bg-blue-50" },
  { href: "/games", label: "試合", icon: Trophy, iconColor: "text-orange-500", bgColor: "bg-orange-50" },
  { href: "/kids", label: "キッズ", icon: Star, iconColor: "text-yellow-500", bgColor: "bg-yellow-50" },
  { href: "/albums", label: "アルバム", icon: Camera, iconColor: "text-pink-500", bgColor: "bg-pink-50" },
  { href: "/ranking", label: "ランキング", icon: BarChart3, iconColor: "text-purple-500", bgColor: "bg-purple-50" },
  {
    href: "/accounting",
    label: "会計",
    icon: Wallet,
    iconColor: "text-green-500",
    bgColor: "bg-green-50",
    requiredPermissions: ACCOUNTING_MANAGER_GROUPS,
  },
  { href: "/shop", label: "ショップ", icon: ShoppingBag, iconColor: "text-red-500", bgColor: "bg-red-50" },
  { href: "/bugs", label: "バグ報告", icon: Bug, iconColor: "text-amber-500", bgColor: "bg-amber-50" },
  {
    href: "/teams/search",
    label: "チーム検索",
    icon: Search,
    iconColor: "text-cyan-500",
    bgColor: "bg-cyan-50",
    requiredPermissions: INTER_TEAM_PERMISSION_GROUPS,
  },
  { href: "/teams/records", label: "対戦成績", icon: TrendingUp, iconColor: "text-teal-500", bgColor: "bg-teal-50" },
  {
    href: "/settings",
    label: "チーム設定",
    icon: Settings,
    iconColor: "text-gray-500",
    bgColor: "bg-gray-50",
    visible: (p) => p.canManageSettings() || p.canManageMembersPage(),
  },
  { href: "/mypage", label: "マイページ", icon: User, iconColor: "text-indigo-500", bgColor: "bg-indigo-50" },
];

function useCurrentUserDisplay(currentMembership: { permission_group: string; is_admin: boolean } | null | undefined) {
  // 表示名を出すだけなので、認証の確認は共有のユーザー ID（通信しない getSession）を使う
  const { userId } = useAuthUser();
  // 取得した表示名はユーザー ID とペアで持ち、別のユーザーになったら前の名前を出さない
  const [displayNameState, setDisplayNameState] = useState<{ userId: string; name: string } | null>(null);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    async function fetch() {
      try {
        // 自分のプロフィールはマイページなどと共有する（my-data.ts。取得済みなら問い合わせない）
        const data = await getMyProfile(userId!);
        if (!cancelled && data.display_name) {
          setDisplayNameState({ userId: userId!, name: data.display_name });
        }
      } catch {
        // ignore
      }
    }
    fetch();
    // プロフィールを編集したら取り直す
    window.addEventListener(MY_PROFILE_UPDATED_EVENT, fetch);
    return () => {
      cancelled = true;
      window.removeEventListener(MY_PROFILE_UPDATED_EVENT, fetch);
    };
  }, [userId]);
  const displayName =
    userId && displayNameState?.userId === userId ? displayNameState.name : "";

  const roleLabel = currentMembership
    ? getRoleLabel(currentMembership.permission_group)
    : "";
  const isAdmin = currentMembership?.is_admin ?? false;

  const userLabel = displayName
    ? `${displayName}（${roleLabel}${isAdmin ? "・チーム管理者" : ""}）`
    : "";

  return userLabel;
}

function SidebarTeamBanner() {
  const { currentTeam } = useCurrentTeam();
  const teamName = currentTeam?.name || "";
  const initial = teamName.charAt(0);
  const hasBanner = Boolean(currentTeam?.banner_url);
  // バナー画像の上は写真 + black/20 オーバーレイなので従来どおり白文字。
  // チームカラーのグラデーションが背景のときだけ、淡い色でも読めるよう
  // コントラストを担保した --team-color-foreground を使う
  const brandingTextClass = hasBanner
    ? "text-white"
    : "text-[var(--team-color-foreground)]";

  return (
    <div>
      <div className="relative h-20 overflow-hidden">
        {/* バナー背景 */}
        {currentTeam?.banner_url ? (
          <Image
            src={currentTeam.banner_url}
            alt=""
            fill
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : (
          /* バナー未設定時はチームカラーのグラデーションで代替 */
          <div className="absolute inset-0 bg-gradient-to-r from-[var(--team-color)] to-[var(--team-color-light)]" />
        )}

        {/* オーバーレイ */}
        <div className="absolute inset-0 bg-black/20" />

        {/* コンテンツ */}
        <div className="relative h-full flex items-center px-4">
          <div className="flex items-center gap-3">
            {/* ロゴ */}
            {currentTeam?.logo_url ? (
              <Image
                src={currentTeam.logo_url}
                alt=""
                width={32}
                height={32}
                className="w-8 h-8 rounded-full object-cover border-2 border-white"
              />
            ) : (
              <div
                className={cn(
                  "w-8 h-8 rounded-full bg-white/30 flex items-center justify-center font-bold text-sm",
                  brandingTextClass
                )}
              >
                {initial}
              </div>
            )}
            {/* チーム名 */}
            <h1
              className={cn(
                "font-bold text-lg drop-shadow-sm truncate max-w-[160px]",
                brandingTextClass
              )}
            >
              {teamName}
            </h1>
          </div>
        </div>
      </div>
    </div>
  );
}

function SidebarLogoutButton() {
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      // LINE ログイン用ライブラリ（@line/liff、約29KB）はログアウトの操作をしたときだけ読み込む
      const { logout } = await import("@/lib/line/liff");
      await logout();
      window.location.href = "/login";
    } catch {
      setIsLoggingOut(false);
    }
  };

  return (
    <button
      onClick={handleLogout}
      disabled={isLoggingOut}
      className={cn(
        "flex w-full items-center rounded-lg px-3 py-2.5 transition-colors",
        "hover:bg-red-50 disabled:opacity-50"
      )}
    >
      <div className="flex items-center gap-3">
        <div className="rounded-full bg-red-50 p-2">
          <LogOut className="h-5 w-5 text-red-500" />
        </div>
        <p className="text-sm font-medium text-red-600">
          {isLoggingOut ? "ログアウト中..." : "ログアウト"}
        </p>
      </div>
    </button>
  );
}

function TeamBrandingHeader({
  unreadNotificationCount,
  userLabel,
}: {
  unreadNotificationCount: number;
  /** 名前・役割の表示（表示名の取得はレイアウトで1回だけ行い、サイドバーと共用する） */
  userLabel: string;
}) {
  const { currentTeam } = useCurrentTeam();
  const teamName = currentTeam?.name || "";
  const initial = teamName.charAt(0);
  const hasBanner = Boolean(currentTeam?.banner_url);
  // バナー画像の上は写真 + black/20 オーバーレイなので従来どおり白文字。
  // チームカラーのグラデーションが背景のときだけ、淡い色でも読めるよう
  // コントラストを担保した --team-color-foreground を使う
  const brandingTextClass = hasBanner
    ? "text-white"
    : "text-[var(--team-color-foreground)]";

  return (
    <header className="sticky top-0 z-30 overflow-hidden lg:hidden">
      <div className="relative h-20">
        {/* バナー背景 */}
        {currentTeam?.banner_url ? (
          <Image
            src={currentTeam.banner_url}
            alt=""
            fill
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : (
          /* バナー未設定時はチームカラーのグラデーションで代替 */
          <div className="absolute inset-0 bg-gradient-to-r from-[var(--team-color)] to-[var(--team-color-light)]" />
        )}

        {/* オーバーレイ */}
        <div className="absolute inset-0 bg-black/20" />

        {/* コンテンツ */}
        <div className="relative h-full flex items-center justify-between px-4">
          <div className="flex items-center gap-3">
            {/* ロゴ */}
            {currentTeam?.logo_url ? (
              <Image
                src={currentTeam.logo_url}
                alt=""
                width={32}
                height={32}
                className="w-8 h-8 rounded-full object-cover border-2 border-white"
              />
            ) : (
              <div
                className={cn(
                  "w-8 h-8 rounded-full bg-white/30 flex items-center justify-center font-bold text-sm",
                  brandingTextClass
                )}
              >
                {initial}
              </div>
            )}
            {/* チーム名 */}
            <h1 className={cn("font-bold text-lg drop-shadow-sm", brandingTextClass)}>
              {teamName}
            </h1>
          </div>

          {/* 通知ベル */}
          <Link
            href="/notifications"
            aria-label={unreadNotificationCount > 0 ? `通知（未読 ${unreadNotificationCount} 件）` : "通知"}
            className="relative flex h-11 w-11 items-center justify-center"
          >
            <svg
              aria-hidden="true"
              className="h-6 w-6 text-white drop-shadow-sm"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth={1.5}
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M14.857 17.082a23.848 23.848 0 0 0 5.454-1.31A8.967 8.967 0 0 1 18 9.75V9A6 6 0 0 0 6 9v.75a8.967 8.967 0 0 1-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 0 1-5.714 0m5.714 0a3 3 0 1 1-5.714 0"
              />
            </svg>
            {unreadNotificationCount > 0 && (
              <span className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-destructive text-[10px] font-bold text-destructive-foreground">
                {unreadNotificationCount > 99
                  ? "99+"
                  : unreadNotificationCount}
              </span>
            )}
          </Link>
        </div>
      </div>
      {/* ユーザー名・役割 */}
      {userLabel && (
        <div className="bg-white px-4 py-1">
          <p className="text-sm text-gray-600 text-right truncate">{userLabel}</p>
        </div>
      )}
    </header>
  );
}

function useUnreadPostCount() {
  const { currentTeam } = useCurrentTeam();
  const { userId } = useAuthUser();
  // 件数はチーム・ユーザーとペアで持ち、チームやユーザーが変わったら前の件数を出さない
  const [countState, setCountState] = useState<{ key: string; count: number } | null>(null);
  const key = currentTeam && userId ? `${currentTeam.id}:${userId}` : null;

  useEffect(() => {
    if (!currentTeam || !userId) return;
    let cancelled = false;
    const fetchKey = `${currentTeam.id}:${userId}`;

    async function fetch() {
      try {
        const c = await getUnreadCount(currentTeam!.id, userId!);
        if (!cancelled) setCountState({ key: fetchKey, count: c });
      } catch {
        // ignore
      }
    }
    // チームの連絡の追加・削除を Realtime で受けて取り直す（まとめて 1 回）。念のため 5 分ごと、
    // Realtime がつながっていない間は 60 秒ごとに取得する。タブが非表示の間は購読をやめ、
    // 表示に戻ったら 1 回取得してから購読し直す（ADR-0113）
    const teamId = currentTeam.id;
    const stopRefresh = startRealtimeAwareRefresh(fetch, (handlers) =>
      subscribeToTeamPostChanges(teamId, handlers)
    );
    // 自分が連絡を読んだら（既読が変わったら）すぐ取り直す
    window.addEventListener(POSTS_READ_UPDATED_EVENT, fetch);
    return () => {
      cancelled = true;
      stopRefresh();
      window.removeEventListener(POSTS_READ_UPDATED_EVENT, fetch);
    };
  }, [currentTeam, userId]);

  return key && countState?.key === key ? countState.count : 0;
}

function useUnreadNotificationCount() {
  const { userId } = useAuthUser();
  const [countState, setCountState] = useState<{ userId: string; count: number } | null>(null);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;

    async function fetchCount() {
      try {
        const c = await getUnreadNotificationCount(userId!);
        if (!cancelled) setCountState({ userId: userId!, count: c });
      } catch {
        // ignore
      }
    }
    // 自分の通知の追加・更新を Realtime で受けて取り直す（まとめて 1 回）。念のため 5 分ごと、
    // Realtime がつながっていない間は 60 秒ごとに取得する。タブが非表示の間は購読をやめ、
    // 表示に戻ったら 1 回取得してから購読し直す（ADR-0113）
    const currentUserId = userId;
    const stopRefresh = startRealtimeAwareRefresh(fetchCount, (handlers) =>
      subscribeToMyNotificationChanges(currentUserId, handlers)
    );
    // 既読化に成功したら Realtime を待たずに件数を取り直す
    window.addEventListener(NOTIFICATIONS_UPDATED_EVENT, fetchCount);
    return () => {
      cancelled = true;
      stopRefresh();
      window.removeEventListener(NOTIFICATIONS_UPDATED_EVENT, fetchCount);
    };
  }, [userId]);

  return userId && countState?.userId === userId ? countState.count : 0;
}

/**
 * 在籍中のチームがないときの移動先を決める（承認待ちの参加申請があれば承認待ち画面、なければチーム作成）。
 * useCurrentTeam は在籍中のチームしか返さないため、本人の team_members 行を在籍状態を問わず取得し直す。
 * 取得に失敗した場合はチーム作成へ送る（/onboarding でも同じ判定をして承認待ち画面へ送り直す）
 */
async function resolveNoTeamDestination(): Promise<string> {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.user) return ONBOARDING_PATH;
    const { data, error } = await supabase
      .from("team_members")
      .select("is_active, left_at")
      .eq("user_id", session.user.id);
    if (error) return ONBOARDING_PATH;
    const destination = resolveMembershipDestination(
      (data ?? []).filter(isMembershipStateRow)
    );
    // 在籍中の行があるのに useCurrentTeam が空を返した（直後に承認された等）場合も、
    // /home へ送るとこのガードに戻ってくるため、判定し直せるチーム作成（→ /home へ送り直す）へ進める
    return destination === PENDING_APPROVAL_PATH ? PENDING_APPROVAL_PATH : ONBOARDING_PATH;
  } catch {
    return ONBOARDING_PATH;
  }
}

function useTeamMembershipGuard() {
  const { teams, currentMembership, isLoading } = useCurrentTeam();
  const router = useRouter();

  useEffect(() => {
    if (isLoading) return;
    if (teams.length > 0) return;
    // 在籍中のチームがない場合、承認待ちなら承認待ち画面、そうでなければオンボーディングへリダイレクト
    let cancelled = false;
    resolveNoTeamDestination().then((destination) => {
      if (!cancelled) router.replace(destination);
    });
    return () => {
      cancelled = true;
    };
  }, [isLoading, teams, router]);

  return { isLoading, hasTeam: teams.length > 0, currentMembership };
}

export default function MainLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const unreadPostCount = useUnreadPostCount();
  const unreadNotificationCount = useUnreadNotificationCount();
  const { isLoading: guardLoading, hasTeam, currentMembership } = useTeamMembershipGuard();
  const userLabel = useCurrentUserDisplay(currentMembership);
  const isAdminUser = currentMembership?.is_admin ?? false;
  const permissionGroup = currentMembership?.permission_group ?? null;
  const permission = usePermission(permissionGroup, isAdminUser);
  const visibleSidebarItems = SIDEBAR_ITEMS.filter((item) => {
    // requiredPermissions と visible の両方が指定されている場合は両方を満たすこと
    if (item.requiredPermissions && !permission.hasPermission(item.requiredPermissions)) {
      return false;
    }
    if (item.visible && !item.visible(permission)) return false;
    return true;
  });

  if (guardLoading || !hasTeam) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="text-center">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent mx-auto" />
          <p className="mt-2 text-sm text-muted-foreground">読み込み中...</p>
        </div>
      </div>
    );
  }

  return (
    <ThemeProvider>
      {/* チームカラーを CSS 変数へ適用（描画なし） */}
      <TeamTheme />
      {/* 連絡の未読件数はページ（ホーム）でも同じ値を使う（問い合わせを1回にする） */}
      <UnreadPostCountContext.Provider value={unreadPostCount}>
        <div className="flex min-h-screen bg-background">
          {/* PC用サイドバー */}
          <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 lg:border-r lg:border-border lg:bg-card">
            <SidebarTeamBanner />
            <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
              <p className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{userLabel}</p>
              <Link
                href="/notifications"
                aria-label={unreadNotificationCount > 0 ? `通知（未読 ${unreadNotificationCount} 件）` : "通知"}
                className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-lg hover:bg-muted"
              >
                <svg
                  aria-hidden="true"
                  className="h-6 w-6 text-muted-foreground"
                  fill="none"
                  viewBox="0 0 24 24"
                  strokeWidth={1.5}
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M14.857 17.082a23.848 23.848 0 0 0 5.454-1.31A8.967 8.967 0 0 1 18 9.75V9A6 6 0 0 0 6 9v.75a8.967 8.967 0 0 1-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 0 1-5.714 0m5.714 0a3 3 0 1 1-5.714 0"
                  />
                </svg>
                {unreadNotificationCount > 0 && (
                  <span className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground">
                    {unreadNotificationCount > 99
                      ? "99+"
                      : unreadNotificationCount}
                  </span>
                )}
              </Link>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-4">
              <ul className="space-y-1">
                {visibleSidebarItems.map((item) => {
                  const isActive =
                    pathname === item.href ||
                    pathname.startsWith(item.href + "/");
                  const showBadge = item.href === "/posts" && unreadPostCount > 0;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        className={cn(
                          "flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                          isActive
                            ? "bg-primary/10 text-primary"
                            : "text-muted-foreground hover:bg-muted hover:text-foreground"
                        )}
                      >
                        <div className="flex items-center gap-3">
                          <div className={cn("rounded-full p-1.5", item.bgColor)}>
                            <item.icon className={cn("h-5 w-5", item.iconColor)} />
                          </div>
                          {item.label}
                        </div>
                        {showBadge && (
                          <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-destructive px-1.5 text-[10px] font-bold text-destructive-foreground">
                            {unreadPostCount > 99 ? "99+" : unreadPostCount}
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
              {/* セパレーター */}
              <div className="my-2 border-t border-gray-200" />
              {/* ログアウト */}
              <SidebarLogoutButton />
            </nav>
          </aside>

          {/* メインコンテンツエリア */}
          <div className="flex flex-1 flex-col lg:pl-64">
            {/* ヘッダー（チームブランディング対応） */}
            <TeamBrandingHeader
              unreadNotificationCount={unreadNotificationCount}
              userLabel={userLabel}
            />

            {/* Web Push の購読をサーバーと同期（通知を許可済みの端末のみ。表示なし） */}
            <PushSubscriptionSync />

            {/* メインコンテンツ */}
            <main className="flex-1 pb-20 lg:pb-8 overflow-x-clip max-w-[100vw]">
              <div className="app-container">{children}</div>
            </main>

            {/* モバイル用下部タブナビゲーション */}
            <nav className="fixed bottom-0 left-0 right-0 z-30 border-t border-border bg-card lg:hidden">
              <div className="flex h-16 items-center justify-around" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
                {TAB_ITEMS.map((item) => {
                  const isActive =
                    pathname === item.href ||
                    pathname.startsWith(item.href + "/");
                  const showBadge = item.href === "/posts" && unreadPostCount > 0;
                  return (
                    // 自動の先読みはせず、タップを始めたときだけ先読みする（遅い回線で本来の通信と帯域を奪い合わない）
                    <IntentPrefetchLink
                      key={item.href}
                      href={item.href}
                      className="relative flex min-h-[44px] min-w-[44px] flex-col items-center justify-center gap-0.5"
                    >
                      {item.icon(isActive)}
                      {showBadge && (
                        <span className="absolute right-1 top-0 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground">
                          {unreadPostCount > 99 ? "99+" : unreadPostCount}
                        </span>
                      )}
                      <span
                        className={cn(
                          "text-[10px] font-medium",
                          isActive ? "text-primary" : "text-muted-foreground"
                        )}
                      >
                        {item.label}
                      </span>
                    </IntentPrefetchLink>
                  );
                })}
              </div>
            </nav>
          </div>
        </div>
      </UnreadPostCountContext.Provider>
    </ThemeProvider>
  );
}
