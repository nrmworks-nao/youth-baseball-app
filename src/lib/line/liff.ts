"use client";

import liff from "@line/liff";
import { getSupabase } from "@/lib/supabase/client";

const LIFF_ID = process.env.NEXT_PUBLIC_LIFF_ID || "";

let isInitialized = false;

/**
 * LIFF IDを取得（デバッグ用）
 */
export function getLiffId(): string {
  return LIFF_ID;
}

/**
 * LIFF初期化済みかどうか
 */
export function isLiffInitialized(): boolean {
  return isInitialized;
}

/**
 * LIFF SDK初期化
 */
export async function initializeLiff(): Promise<void> {
  if (isInitialized) return;

  if (!LIFF_ID) {
    const err = new Error("NEXT_PUBLIC_LIFF_ID が設定されていません");
    console.error("LIFF初期化に失敗しました:", err.message);
    throw err;
  }

  try {
    await liff.init({ liffId: LIFF_ID });
    isInitialized = true;
  } catch (error) {
    console.error("LIFF初期化に失敗しました:", error);
    throw error;
  }
}

/**
 * ログイン結果の型定義
 */
export interface LoginResult {
  success: boolean;
  redirectTo: string;
  userId?: string;
  error?: string;
  userSaveResult?: string;
}

/**
 * LINE認証コールバックかどうかを判定
 * LINE認証後のリダイレクトでURLにLIFF関連パラメータが付く
 */
function isAuthCallback(): boolean {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  const hash = window.location.hash;
  return (
    params.has("code") ||
    params.has("liffClientId") ||
    params.has("liffRedirectUri") ||
    hash.includes("access_token")
  );
}

/**
 * LINEログイン実行 → Supabase Auth連携 → 遷移先判定
 */
export async function loginWithLine(): Promise<LoginResult> {
  await initializeLiff();

  if (liff.isLoggedIn()) {
    // LIFF認証済み → アクセストークンでサーバー認証
    const accessToken = liff.getAccessToken();

    if (accessToken) {
      return await authenticateWithServer({ accessToken });
    }

    // アクセストークンが取得できない場合はIDトークンで認証（フォールバック）
    const idToken = liff.getIDToken();
    if (idToken) {
      return await authenticateWithServer({ idToken });
    }

    // LINE userId は公開され得る識別子であり資格情報ではないため、
    // プロフィール（userId）直送での認証は行わない（サーバー側でも受理しない）。
    // トークンが両方取得できない場合はセッション異常として再ログインを促す
    return {
      success: false,
      redirectTo: "/login",
      error:
        "LINE認証情報の取得に失敗しました。再度LINEでログインしてください。",
    };
  }

  // LIFF未ログイン状態
  // 認証コールバック中か、既に認証試行済みかをチェック
  const callbackDetected = isAuthCallback();
  const authAttempted =
    typeof window !== "undefined" &&
    sessionStorage.getItem("liff_auth_started") === "1";

  if (callbackDetected || authAttempted) {
    // LINE認証から戻ってきたがLIFFセッションが確立されていない
    // 無限ループを防止するためフラグをクリア
    if (typeof window !== "undefined") {
      sessionStorage.removeItem("liff_auth_started");
    }

    // アクセストークンが取得できるか試行
    const accessToken = liff.getAccessToken();
    if (accessToken) {
      return await authenticateWithServer({ accessToken });
    }

    // IDトークンが取得できるか試行
    const idToken = liff.getIDToken();
    if (idToken) {
      return await authenticateWithServer({ idToken });
    }
    return {
      success: false,
      redirectTo: "/login",
      error:
        "LINE認証は成功しましたが、セッションの確立に失敗しました。再度お試しください。",
    };
  }

  // 初回認証 → LINEログイン画面へリダイレクト
  if (typeof window !== "undefined") {
    sessionStorage.setItem("liff_auth_started", "1");
  }
  liff.login({ redirectUri: window.location.origin + "/login" });
  return { success: false, redirectTo: "/login" };
}

/** /api/auth/line への認証リクエストのタイムアウト（ms） */
const AUTH_FETCH_TIMEOUT_MS = 15000;

/** クライアント側 setSession の待ち時間上限（ms）。詳細は呼び出し箇所のコメント参照 */
const SET_SESSION_TIMEOUT_MS = 4000;

/**
 * サーバーに認証データを送信してSupabaseセッションを確立
 */
async function authenticateWithServer(authData: {
  accessToken?: string;
  idToken?: string;
}): Promise<LoginResult> {
  // 応答が返らない場合に「準備中...」のまま止まり続けないよう打ち切る
  const controller = new AbortController();
  const fetchTimeoutId = setTimeout(
    () => controller.abort(),
    AUTH_FETCH_TIMEOUT_MS
  );

  try {
    const response = await fetch("/api/auth/line", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(authData),
      signal: controller.signal,
    });

    const data = await response.json();

    if (!response.ok) {
      console.error("LINE認証APIエラー:", data.error);
      return {
        success: false,
        redirectTo: "/login",
        error: data.error || "認証に失敗しました",
        userSaveResult: data.details,
      };
    }

    // Supabaseクライアント側にセッションを設定。
    // LINEアプリ内ブラウザで setSession が応答しなくなる事象
    // （Navigator LockManager のロック競合）が報告されているため、
    // 一定時間で見切って画面遷移を優先する。認証Cookie（httpOnly）は
    // 直前のレスポンスで設定済みなのでサーバー側の認証は成立しており、
    // クライアントセッションは次回ロード時の自動ログインで確立される。
    if (data.session) {
      const supabase = getSupabase();
      try {
        await Promise.race([
          supabase.auth.setSession({
            access_token: data.session.access_token,
            refresh_token: data.session.refresh_token,
          }),
          new Promise((_, reject) =>
            setTimeout(
              () => reject(new Error("setSession がタイムアウトしました")),
              SET_SESSION_TIMEOUT_MS
            )
          ),
        ]);
      } catch (sessionError) {
        console.error(
          "クライアントセッションの設定を見送って遷移します:",
          sessionError
        );
      }
    }

    // 成功時にフラグをクリア
    if (typeof window !== "undefined") {
      sessionStorage.removeItem("liff_auth_started");
    }

    return {
      success: true,
      redirectTo: data.redirectTo || "/home",
      userId: data.userId,
      userSaveResult: "保存成功",
    };
  } catch (err) {
    console.error("認証サーバーエラー:", err);
    const isTimeout = err instanceof DOMException && err.name === "AbortError";
    return {
      success: false,
      redirectTo: "/login",
      error: isTimeout
        ? "サーバーの応答がありません。通信環境をご確認のうえ再度お試しください。"
        : "サーバーとの通信に失敗しました",
    };
  } finally {
    clearTimeout(fetchTimeoutId);
  }
}

/**
 * LINEプロフィール情報を取得
 */
export async function getLineProfile() {
  await initializeLiff();
  if (!liff.isLoggedIn()) return null;
  return liff.getProfile();
}

/**
 * ログアウト（共通処理）
 *
 * Supabaseセッション破棄 → サーバーセッションCookie削除（httpOnlyのためAPI経由）
 * → LIFFログアウト → セッションフラグ整理 の順で実行する。
 * 各手順が失敗してもログアウトは続行する（常に完了させる）。
 * 画面遷移は呼び出し側で行うこと。
 */
export async function logout(): Promise<void> {
  // Supabase クライアント側セッションを破棄
  // signOut は例外を throw せず { error } を返すため、戻り値で失敗を検知する。
  // 失敗しても logout API のサーバー側失効で補完されるため続行する。
  const supabase = getSupabase();
  const { error: signOutError } = await supabase.auth.signOut();
  if (signOutError) {
    console.error("Supabaseサインアウトに失敗しました:", signOutError);
  }

  // httpOnly の認証CookieはJSから削除できないため、サーバーAPIで削除する
  // （サーバー側で refresh token の失効も best-effort で実行される）
  try {
    const res = await fetch("/api/auth/logout", { method: "POST" });
    if (!res.ok) {
      console.error("認証Cookieの削除に失敗しました: HTTP", res.status);
    }
  } catch (error) {
    console.error("認証Cookieの削除に失敗しました:", error);
  }

  // LIFFセッションをログアウト
  try {
    if (isInitialized && liff.isLoggedIn()) {
      liff.logout();
    }
  } catch {
    // LIFFログアウト失敗は無視
  }

  if (typeof window !== "undefined") {
    // 認証試行フラグをクリア（ログイン画面での誤発火防止）
    sessionStorage.removeItem("liff_auth_started");
    // ログアウト直後フラグを設定（ログイン画面の自動再ログイン抑止用）
    sessionStorage.setItem("just_logged_out", "1");
  }
}

/**
 * ログイン済みかどうか
 */
export function isLoggedIn(): boolean {
  return isInitialized && liff.isLoggedIn();
}

/**
 * LIFF内ブラウザかどうか
 */
export function isInLiffBrowser(): boolean {
  return isInitialized && liff.isInClient();
}
