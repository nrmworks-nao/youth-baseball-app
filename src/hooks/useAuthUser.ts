"use client";

import { useSyncExternalStore } from "react";
import { supabase } from "@/lib/supabase/client";
import {
  createAuthUserStore,
  INITIAL_AUTH_USER_STATE,
  type AuthUserState,
} from "@/lib/supabase/auth-user-store";

/** アプリ全体で 1 つのストア（最初に使われたときに getSession / onAuthStateChange を始める） */
const authUserStore = createAuthUserStore(() => supabase.auth);

/**
 * ログイン中のユーザー ID（表示・絞り込み用）。画面内のどこで使っても認証の確認は 1 回だけ。
 * 権限の判断には使わない（サーバー側の RLS・API の getUser() で判断する）。
 */
export function useAuthUser(): AuthUserState {
  return useSyncExternalStore(
    authUserStore.subscribe,
    authUserStore.getSnapshot,
    () => INITIAL_AUTH_USER_STATE
  );
}
