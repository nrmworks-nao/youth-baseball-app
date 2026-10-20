import { supabase } from "@/lib/supabase/client";
import { createCurrentTeamStore } from "@/lib/supabase/current-team-store";
import { getMyMemberships } from "@/lib/supabase/my-data";

const CURRENT_TEAM_KEY = "currentTeamId";

/**
 * アプリ全体で 1 つの所属チームのストア（useCurrentTeam の中身。仕組みは current-team-store.ts）。
 * ブラウザでだけ使う（localStorage・window を使う）。
 */
export const currentTeamStore = createCurrentTeamStore({
  async getSessionUserId() {
    const { data, error } = await supabase.auth.getSession();
    return { userId: data.session?.user.id ?? null, error: error ? error.message : null };
  },
  // 所属はプロフィール・子供と一緒に get_my_context の 1 回で取得し、my-data.ts のキャッシュと共有する
  // （起動時は同時に呼ばれたプロフィール・子供の取得と 1 回にまとまる。取り直しのときは fresh で必ず問い合わせる）
  fetchMemberships: (userId, { fresh }) => getMyMemberships(userId, { fresh }),
  getStoredTeamId() {
    if (typeof window === "undefined") return null;
    return localStorage.getItem(CURRENT_TEAM_KEY);
  },
  setStoredTeamId(teamId) {
    if (typeof window === "undefined") return;
    localStorage.setItem(CURRENT_TEAM_KEY, teamId);
  },
  redirectToLogin() {
    window.location.href = "/login";
  },
  onAuthUserChange(callback) {
    // コールバック内で supabase の処理を await しない（ストアの reset は取得を非同期に始めるだけ）
    supabase.auth.onAuthStateChange((_event, session) => callback(session?.user.id ?? null));
  },
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  now: () => Date.now(),
  logError: (message, err) => console.error(message, err ?? ""),
});

/**
 * チーム設定（名前・ロゴ・チームカラーなど）や権限（役割・チーム管理者）を変更したあとに呼び、
 * 共有している所属チームの情報を裏で取り直す（ヘッダーなどにすぐ反映される）。
 */
export function refreshCurrentTeam(): void {
  if (typeof window === "undefined") return;
  currentTeamStore.refresh();
}
