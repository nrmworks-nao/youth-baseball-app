import type { Session } from "@supabase/supabase-js";

/**
 * ブラウザで表示に使うログイン中のユーザー ID を、画面内の部品で共有するストア。
 *
 * - 通信しない getSession()（保存済みセッションの読み出し）で 1 回だけ取得し、以後は onAuthStateChange で追従する。
 *   supabase-js の auth.getUser() は認証のロックを握ったまま Supabase Auth へ通信し、その間は
 *   ほかのクエリ（アクセストークンを getSession() で取り出す）が全部待たされるため、表示用には使わない。
 * - ここで得たユーザー ID は「表示・絞り込み」用。権限の判断はサーバー側（RLS・API の getUser()）で行う。
 * - ログアウト・別ユーザーでのログインで ID が変わると購読者に通知する（前のユーザーの情報を残さない）。
 */

export interface AuthUserState {
  /** ログイン中のユーザー ID（未ログイン・確認中は null） */
  userId: string | null;
  /** 最初の確認が終わるまで true */
  isLoading: boolean;
}

/** ストアが使う supabase.auth の機能（テストで差し替えられるよう最小限） */
export interface AuthUserSource {
  getSession(): Promise<{ data: { session: Session | null }; error: unknown }>;
  onAuthStateChange(callback: (event: string, session: Session | null) => void): {
    data: { subscription: { unsubscribe(): void } };
  };
}

export interface AuthUserStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): AuthUserState;
}

export const INITIAL_AUTH_USER_STATE: AuthUserState = { userId: null, isLoading: true };

export function createAuthUserStore(getSource: () => AuthUserSource): AuthUserStore {
  let state: AuthUserState = INITIAL_AUTH_USER_STATE;
  const listeners = new Set<() => void>();
  let started = false;

  const setUserId = (userId: string | null) => {
    // 同じユーザーのトークン更新（TOKEN_REFRESHED）などでは再描画させない
    if (!state.isLoading && state.userId === userId) return;
    state = { userId, isLoading: false };
    listeners.forEach((listener) => listener());
  };

  const start = () => {
    if (started) return;
    started = true;
    const source = getSource();
    // ログイン・ログアウト・トークン更新に追従する（コールバック内で supabase の処理を await しないこと）
    source.onAuthStateChange((_event, session) => setUserId(session?.user.id ?? null));
    source
      .getSession()
      .then(({ data, error }) => {
        // 通信失敗によるトークン更新エラーなどは未ログインとみなさない（確認中のまま。onAuthStateChange を待つ）
        if (error) return;
        setUserId(data.session?.user.id ?? null);
      })
      .catch(() => {
        // 同上
      });
  };

  return {
    subscribe(listener) {
      start();
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot() {
      return state;
    },
  };
}
