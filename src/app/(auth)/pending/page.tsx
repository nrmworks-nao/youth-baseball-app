"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { Button } from "@/components/ui/button";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import { PendingApprovalNotice } from "@/components/features/auth/pending-approval-notice";
import { supabase } from "@/lib/supabase/client";
import { logout } from "@/lib/line/liff";
import {
  PENDING_APPROVAL_PATH,
  isMembershipStateRow,
  isPendingMembership,
  resolveMembershipDestination,
  type MembershipStateRow,
} from "@/lib/utils/invite-membership";

/** セッション復元の試行回数と間隔（/onboarding と同じ。リロード直後・バックグラウンド復帰直後のタイミング対策） */
const SESSION_CHECK_MAX_ATTEMPTS = 3;
const SESSION_CHECK_RETRY_DELAY_MS = 1000;

type PendingMembershipRow = MembershipStateRow & { team_id: string };

type ViewState =
  | { kind: "loading" }
  | { kind: "pending"; teamNames: string[] }
  | { kind: "error" };

function isPendingPageRow(value: unknown): value is PendingMembershipRow {
  return (
    isMembershipStateRow(value) &&
    typeof (value as Record<string, unknown>).team_id === "string"
  );
}

function isTeamNameRow(value: unknown): value is { id: string; name: string } {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === "string" && typeof row.name === "string";
}

/**
 * 承認待ち画面
 *
 * 在籍中のチームがなく、参加申請の承認待ち（team_members.is_active = false かつ left_at IS NULL）が
 * ある人のログイン後の遷移先。ログイン API・(main) レイアウトのガード・/onboarding から送られてくる。
 * 表示のたびに所属状況を確認し、承認済み（在籍中）なら /home、承認待ちでなければ /onboarding へ移動する。
 *
 * Middleware は認証 Cookie の有無しか見ないため、/onboarding と同じく公開パスとし、
 * セッションの確認（復元の再試行を含む）はこのページで行う。
 */
export default function PendingPage() {
  const [view, setView] = useState<ViewState>({ kind: "loading" });
  const [isRechecking, setIsRechecking] = useState(false);
  const [recheckMessage, setRecheckMessage] = useState<string | null>(null);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  // アンマウント後の再試行・state 更新を止める
  const mountedRef = useRef(true);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /**
   * 所属状況を確認して、承認待ちなら画面に表示し、そうでなければ遷移する
   * @returns 承認待ちの表示を続ける場合 true
   */
  const loadMembership = useCallback(async (userId: string): Promise<boolean> => {
    // 自分の行は在籍状態にかかわらず RLS（team_members_select_own）で閲覧できる
    const { data, error } = await supabase
      .from("team_members")
      .select("team_id, is_active, left_at")
      .eq("user_id", userId);
    if (!mountedRef.current) return false;
    if (error) {
      setView({ kind: "error" });
      return false;
    }

    const rows: PendingMembershipRow[] = (data ?? []).filter(isPendingPageRow);
    const destination = resolveMembershipDestination(rows);
    if (destination !== PENDING_APPROVAL_PATH) {
      // 戻るボタンで承認待ち画面に戻らないよう replace（遷移が終わるまでローディング表示のまま）
      window.location.replace(destination);
      return false;
    }

    // 承認待ちのチーム名（取得できなければチーム名なしで表示する）
    const pendingTeamIds = rows.filter(isPendingMembership).map((r) => r.team_id);
    let teamNames: string[] = [];
    const { data: teams, error: teamsError } = await supabase
      .from("teams")
      .select("id, name")
      .in("id", pendingTeamIds);
    if (!mountedRef.current) return false;
    if (!teamsError && teams) {
      const nameById = new Map(
        teams.filter(isTeamNameRow).map((t) => [t.id, t.name] as const)
      );
      teamNames = pendingTeamIds
        .map((id) => nameById.get(id))
        .filter((name): name is string => typeof name === "string" && name.length > 0);
    }

    setView({ kind: "pending", teamNames });
    return true;
  }, []);

  /** セッションの復元を待ってから所属状況を確認する */
  const checkStatus = useCallback(
    async (attempt = 1) => {
      let session: Session | null = null;
      try {
        const { data, error } = await supabase.auth.getSession();
        if (!error) session = data.session;
      } catch {
        // 通信失敗などは再試行で吸収する
      }
      if (!mountedRef.current) return;

      if (session?.user) {
        try {
          await loadMembership(session.user.id);
        } catch {
          if (mountedRef.current) setView({ kind: "error" });
        }
        return;
      }

      if (attempt < SESSION_CHECK_MAX_ATTEMPTS) {
        retryTimerRef.current = setTimeout(() => {
          retryTimerRef.current = null;
          if (mountedRef.current) checkStatus(attempt + 1);
        }, SESSION_CHECK_RETRY_DELAY_MS);
        return;
      }
      // 再試行しても復元できない → 本当に未ログイン
      window.location.href = "/login";
    },
    [loadMembership]
  );

  useEffect(() => {
    mountedRef.current = true;
    checkStatus();
    return () => {
      mountedRef.current = false;
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    };
  }, [checkStatus]);

  const handleRetry = () => {
    setView({ kind: "loading" });
    checkStatus();
  };

  // 承認されたかをその場で確認する（承認済みなら /home へ移動する）
  const handleRecheck = async () => {
    setIsRechecking(true);
    setRecheckMessage(null);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!mountedRef.current) return;
      if (!session?.user) {
        window.location.href = "/login";
        return;
      }
      const stillPending = await loadMembership(session.user.id);
      if (stillPending && mountedRef.current) {
        setRecheckMessage("まだ承認されていません。承認されるまでお待ちください。");
      }
    } catch {
      if (mountedRef.current) setView({ kind: "error" });
    } finally {
      if (mountedRef.current) setIsRechecking(false);
    }
  };

  const handleLogout = async () => {
    setIsLoggingOut(true);
    setLogoutError(null);
    try {
      await logout();
      window.location.href = "/login";
    } catch {
      setLogoutError("ログアウトに失敗しました。もう一度お試しください。");
      setIsLoggingOut(false);
    }
  };

  if (view.kind === "loading") return <Loading className="min-h-screen" />;

  if (view.kind === "error") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white px-4">
        <ErrorDisplay
          message="参加状況の確認に失敗しました。時間をおいて再度お試しください。"
          onRetry={handleRetry}
        />
      </div>
    );
  }

  return (
    <PendingApprovalNotice
      teamNames={view.teamNames}
      onInvitePage={false}
      actions={
        <>
          <Button
            className="w-full"
            size="lg"
            onClick={handleRecheck}
            disabled={isRechecking || isLoggingOut}
          >
            {isRechecking ? "確認中..." : "承認状況を確認する"}
          </Button>
          <p aria-live="polite" className="text-sm text-gray-600">
            {recheckMessage}
          </p>
          <Button
            className="w-full"
            size="lg"
            variant="outline"
            onClick={handleLogout}
            disabled={isRechecking || isLoggingOut}
          >
            {isLoggingOut ? "ログアウト中..." : "ログアウト"}
          </Button>
          {logoutError && (
            <p role="alert" className="text-sm text-red-600">
              {logoutError}
            </p>
          )}
        </>
      }
    />
  );
}
