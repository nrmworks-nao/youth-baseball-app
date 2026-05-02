"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import {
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
  MessageSquare,
  CalendarDays,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { usePermission } from "@/hooks/usePermission";
import { Loading } from "@/components/ui/loading";
import { cn } from "@/lib/utils/cn";
import { supabase } from "@/lib/supabase/client";
import { isLiffInitialized } from "@/lib/line/liff";
import liff from "@line/liff";

type MenuItem = {
  href: string;
  label: string;
  description: string;
  icon: LucideIcon;
  iconColor: string;
  bgColor: string;
  /** 表示条件（未指定 = 全員表示） */
  visible?: () => boolean;
};

export default function MenuPage() {
  const { currentTeam, currentMembership, isLoading } = useCurrentTeam();
  const {
    canViewLedger,
    canManageFees,
    canManageInterTeam,
    canManageSettings,
    canManageMembersPage,
  } = usePermission(
    currentMembership?.permission_group ?? null,
    currentMembership?.is_admin ?? false
  );

  const MENU_ITEMS: MenuItem[] = useMemo(() => [
    { href: "/members", label: "メンバー", description: "選手・スタッフ一覧", icon: Users, iconColor: "text-blue-500", bgColor: "bg-blue-50" },
    { href: "/games", label: "試合", description: "試合結果・スコア", icon: Trophy, iconColor: "text-orange-500", bgColor: "bg-orange-50" },
    { href: "/kids", label: "キッズ", description: "子ども向け機能", icon: Star, iconColor: "text-yellow-500", bgColor: "bg-yellow-50" },
    { href: "/albums", label: "アルバム", description: "写真・アルバム管理", icon: Camera, iconColor: "text-pink-500", bgColor: "bg-pink-50" },
    { href: "/ranking", label: "ランキング", description: "成績ランキング", icon: BarChart3, iconColor: "text-purple-500", bgColor: "bg-purple-50" },
    { href: "/accounting", label: "会計", description: "会費・請求管理", icon: Wallet, iconColor: "text-green-500", bgColor: "bg-green-50", visible: () => canViewLedger() || canManageFees() },
    { href: "/shop", label: "ショップ", description: "おすすめ商品", icon: ShoppingBag, iconColor: "text-red-500", bgColor: "bg-red-50" },
    { href: "/teams/search", label: "チーム検索", description: "他チームを探す", icon: Search, iconColor: "text-cyan-500", bgColor: "bg-cyan-50", visible: () => canManageInterTeam() },
    { href: "/teams/messages", label: "チーム間メッセージ", description: "他チームとメッセージ交換", icon: MessageSquare, iconColor: "text-cyan-600", bgColor: "bg-cyan-50", visible: () => canManageInterTeam() },
    { href: "/teams/matches", label: "練習試合", description: "練習試合の申し込み・管理", icon: CalendarDays, iconColor: "text-cyan-700", bgColor: "bg-cyan-50", visible: () => canManageInterTeam() },
    { href: "/teams/records", label: "対戦成績", description: "チーム別の勝敗記録", icon: TrendingUp, iconColor: "text-teal-500", bgColor: "bg-teal-50" },
    { href: "/settings", label: "設定", description: "チーム設定・招待", icon: Settings, iconColor: "text-gray-500", bgColor: "bg-gray-50", visible: () => canManageSettings() || canManageMembersPage() },
    { href: "/mypage", label: "マイページ", description: "プロフィール・通知設定", icon: User, iconColor: "text-indigo-500", bgColor: "bg-indigo-50" },
  ], [canViewLedger, canManageFees, canManageInterTeam, canManageSettings, canManageMembersPage]);

  const visibleMenuItems = useMemo(
    () => MENU_ITEMS.filter((item) => !item.visible || item.visible()),
    [MENU_ITEMS]
  );
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      await supabase.auth.signOut();

      // Cookie削除
      document.cookie = "sb-access-token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
      document.cookie = "sb-refresh-token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";

      // LIFF初期化済みの場合はLINEもログアウト
      try {
        if (isLiffInitialized() && liff.isLoggedIn()) {
          liff.logout();
        }
      } catch {
        // LIFFログアウト失敗は無視
      }

      window.location.href = "/login";
    } catch {
      setIsLoggingOut(false);
    }
  };

  if (isLoading) {
    return <Loading text="読み込み中..." />;
  }

  return (
    <div className="flex flex-col">
      <div className="border-b border-gray-200 bg-white px-4 py-3">
        <h2 className="text-base font-bold text-gray-900">メニュー</h2>
        {currentTeam && (
          <p className="text-xs text-muted-foreground">{currentTeam.name}</p>
        )}
      </div>
      <div className="p-4">
        <div className="space-y-1">
          {visibleMenuItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex items-center justify-between rounded-lg px-4 py-3 transition-colors",
                "hover:bg-muted"
              )}
            >
              <div className="flex items-center gap-3">
                <div className={cn("p-2 rounded-full", item.bgColor)}>
                  <item.icon className={cn("w-6 h-6", item.iconColor)} />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-medium text-foreground">{item.label}</p>
                  </div>
                  <p className="text-xs text-muted-foreground">{item.description}</p>
                </div>
              </div>
              <svg
                className="h-4 w-4 text-muted-foreground"
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={1.5}
                stroke="currentColor"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
              </svg>
            </Link>
          ))}
        </div>

        {/* セパレーター */}
        <div className="my-2 border-t border-gray-200" />

        {/* ログアウト */}
        <button
          onClick={handleLogout}
          disabled={isLoggingOut}
          className={cn(
            "flex w-full items-center rounded-lg px-4 py-3 transition-colors",
            "hover:bg-red-50 disabled:opacity-50"
          )}
        >
          <div className="flex items-center gap-3">
            <div className="rounded-full bg-red-50 p-2">
              <LogOut className="h-6 w-6 text-red-500" />
            </div>
            <div>
              <p className="text-sm font-medium text-red-600">
                {isLoggingOut ? "ログアウト中..." : "ログアウト"}
              </p>
            </div>
          </div>
        </button>
      </div>
    </div>
  );
}
