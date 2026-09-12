"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "@/lib/supabase/client";
import type { Team, TeamWithRole, PermissionGroup } from "@/types";

const CURRENT_TEAM_KEY = "currentTeamId";

/** セッション未確立時の再試行回数（ページリロード直後にセッション復元が間に合わないタイミング対策） */
const NO_SESSION_MAX_RETRIES = 3;
/** チーム作成直後に所属が反映されるまでの再試行回数 */
const EMPTY_TEAMS_MAX_RETRIES = 3;
/** 再試行の基本間隔（ms） */
const RETRY_DELAY_MS = 1000;
/** 取得エラー（通信断など）時の再試行間隔の上限（ms）。指数バックオフでここまで広げる */
const ERROR_RETRY_MAX_DELAY_MS = 10000;

function getStoredTeamId(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(CURRENT_TEAM_KEY);
}

function setStoredTeamId(teamId: string) {
  if (typeof window === "undefined") return;
  localStorage.setItem(CURRENT_TEAM_KEY, teamId);
}

export function useCurrentTeam() {
  const [teams, setTeams] = useState<TeamWithRole[]>([]);
  const [currentTeam, setCurrentTeam] = useState<Team | null>(null);
  const [currentMembership, setCurrentMembership] = useState<TeamWithRole | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  // アンマウント後の再試行・state 更新を止める
  const mountedRef = useRef(true);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scheduleRetry = useCallback((fn: () => void, delayMs: number) => {
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    retryTimerRef.current = setTimeout(() => {
      retryTimerRef.current = null;
      if (mountedRef.current) fn();
    }, delayMs);
  }, []);

  /**
   * @param retryCount セッション未確立・所属なしの再試行回数
   * @param errorCount 取得エラー（通信失敗など）の連続回数（バックオフ計算用）
   */
  const fetchTeams = useCallback(
    async (retryCount = 0, errorCount = 0) => {
      try {
        // セッション復元を待つ: getSession() で現在のセッションを確認
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
        if (!mountedRef.current) return;

        if (sessionError) {
          // トークン更新の通信失敗など一時的なエラー。未ログインとは区別し、前回の状態を保ったまま
          // 間隔を広げて再試行する（iOS PWA はバックグラウンド復帰直後の通信が失敗しやすく、
          // ここで未ログイン扱いにすると /onboarding → /login へ飛ばされてループしていた）
          console.error("セッション取得エラー（再試行します）:", sessionError.message);
          const delay = Math.min(RETRY_DELAY_MS * 2 ** errorCount, ERROR_RETRY_MAX_DELAY_MS);
          scheduleRetry(() => fetchTeams(retryCount, errorCount + 1), delay);
          return;
        }

        const sessionUser = sessionData.session?.user;
        if (!sessionUser) {
          if (retryCount < NO_SESSION_MAX_RETRIES) {
            // セッション未確立の場合、リトライ（ページリロード直後のタイミング対策）
            scheduleRetry(() => fetchTeams(retryCount + 1, errorCount), RETRY_DELAY_MS);
            return; // isLoading は true のまま維持
          }
          // 再試行しても確立しない → 本当に未ログイン。Middleware は認証 Cookie の有無しか見ないため、
          // ここでログイン画面へ送る（従来は「所属なし」として /onboarding を経由してから /login に戻されていた）
          setIsLoading(false);
          window.location.href = "/login";
          return;
        }

        const { data, error } = await supabase
          .from("team_members")
          .select("id, permission_group, is_admin, teams(*)")
          .eq("user_id", sessionUser.id)
          .eq("is_active", true);

        if (error) throw error;
        if (!mountedRef.current) return;

        const teamList: TeamWithRole[] = (data || []).map(
          (row: Record<string, unknown>) => ({
            team: row.teams as Team,
            permission_group: row.permission_group as PermissionGroup,
            is_admin: (row.is_admin as boolean) ?? false,
            member_id: row.id as string,
          })
        );

        // チーム作成直後のタイミング問題対策: 結果が空で再試行回数が残っている場合リトライ
        if (teamList.length === 0 && retryCount < EMPTY_TEAMS_MAX_RETRIES) {
          scheduleRetry(() => fetchTeams(retryCount + 1, errorCount), RETRY_DELAY_MS);
          return; // isLoading は true のまま維持
        }

        setTeams(teamList);

        // 現在のチームを決定
        const storedId = getStoredTeamId();
        const found = teamList.find((t) => t.team.id === storedId);
        if (found) {
          setCurrentTeam(found.team);
          setCurrentMembership(found);
        } else if (teamList.length > 0) {
          setCurrentTeam(teamList[0].team);
          setCurrentMembership(teamList[0]);
          setStoredTeamId(teamList[0].team.id);
        }
        setIsLoading(false);
      } catch (err) {
        if (!mountedRef.current) return;
        // 所属チームの取得に失敗（通信失敗など）。「所属なし」と誤認して /onboarding へ送らないよう、
        // 前回の状態を保ったまま間隔を広げて再試行する
        console.error("チーム一覧取得エラー（再試行します）:", err);
        const delay = Math.min(RETRY_DELAY_MS * 2 ** errorCount, ERROR_RETRY_MAX_DELAY_MS);
        scheduleRetry(() => fetchTeams(retryCount, errorCount + 1), delay);
      }
    },
    [scheduleRetry]
  );

  useEffect(() => {
    mountedRef.current = true;
    fetchTeams();
    return () => {
      mountedRef.current = false;
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    };
  }, [fetchTeams]);

  const refetch = useCallback(() => {
    setIsLoading(true);
    fetchTeams();
  }, [fetchTeams]);

  return {
    currentTeam,
    currentMembership,
    teams,
    isLoading,
    refetch,
  };
}
