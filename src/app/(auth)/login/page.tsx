"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { PRIVACY_PATH, TERMS_PATH } from "@/lib/constants/legal";
import Image from "next/image";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loading } from "@/components/ui/loading";
import liff from "@line/liff";
import {
  initializeLiff,
  loginWithLine,
  getLiffId,
  isLoggedIn as isLiffLoggedIn,
} from "@/lib/line/liff";
import type { LoginResult } from "@/lib/line/liff";
import { supabase } from "@/lib/supabase/client";
import { getEmailLoginErrorMessage } from "@/lib/utils/auth-errors";
import { isStandaloneDisplayMode } from "@/lib/utils/pwa";
import {
  clearLoginReturnPath,
  consumeLoginDestination,
  rememberLoginReturnPathForLineLogin,
} from "@/lib/utils/login-return-path";
import { AddToHomeScreenButton } from "@/components/features/auth/add-to-home-screen";

/**
 * 自動ログイン処理全体のウォッチドッグ（ms）。
 * LINEアプリ内ブラウザで liff.init や認証処理が応答しなくなった場合でも、
 * 「準備中...」のまま止まり続けずログインフォームへ落とすための保険。
 */
const LOGIN_WATCHDOG_TIMEOUT_MS = 20000;

/**
 * 既にクライアント側（localStorage）のセッションがあれば、サーバーの認証 Cookie を張り直して遷移する。
 *
 * - 認証 Cookie だけが期限切れ（7日）で Middleware に戻された場合、Cookie を再設定せずに戻すと
 *   Middleware → /login → /home のループになるため、必ず /api/auth/email で Cookie を再設定する
 *   （同 API はトークンを検証して Cookie を設定し、チーム所属に応じた遷移先を返す）。
 * - セッションが無い・無効（API が拒否）な場合はログインフォームを表示する。
 * @returns 遷移する場合 true
 */
async function redirectIfSessionExists(): Promise<boolean> {
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();
  if (error || !session) return false;

  const res = await fetch("/api/auth/email", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
    }),
  });
  if (!res.ok) return false;
  const result = (await res.json()) as { redirectTo?: string };
  window.location.href = consumeLoginDestination(result.redirectTo);
  return true;
}

interface DebugInfo {
  liffStatus: string;
  liffLoggedIn: string;
  accessToken: string;
  supabaseSession: string;
  userSaveResult: string;
  redirectTo: string;
  error: string;
}

export default function LoginPage() {
  const [isLoading, setIsLoading] = useState(true);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isLiffReady, setIsLiffReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // メール/パスワード認証
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isEmailLogging, setIsEmailLogging] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  // ホーム画面アプリ（standalone PWA）で開いている場合は LINE ログインの注意書きを出す
  const [isStandalone, setIsStandalone] = useState(false);

  const [debug, setDebug] = useState<DebugInfo>({
    liffStatus: "初期化中",
    liffLoggedIn: "N/A",
    accessToken: "N/A",
    supabaseSession: "未確認",
    userSaveResult: "未実行",
    redirectTo: "未決定",
    error: "",
  });

  // ログアウト直後フラグの読み取り結果（null = 未読み取り）。
  // dev の StrictMode では useEffect が2回実行され、1回目の削除で2回目が
  // フラグなし扱いになるため、読み取り+削除を useRef で1回に固定する。
  const justLoggedOutRef = useRef<boolean | null>(null);

  useEffect(() => {
    // ログアウト直後フラグを確認（消費は1回きり。リロードで通常動作に戻る）
    // LINEアプリ内ブラウザでは liff.logout 後も liff.init でLINEセッションが復活するため、
    // フラグがある場合は自動再ログインを行わず、通常のログインボタン表示に落とす
    if (justLoggedOutRef.current === null) {
      justLoggedOutRef.current =
        sessionStorage.getItem("just_logged_out") === "1";
      if (justLoggedOutRef.current) {
        sessionStorage.removeItem("just_logged_out");
      }
    }
    const justLoggedOut = justLoggedOutRef.current;

    // 自動ログイン処理が応答しない場合の保険。正常時は init 完了時に解除される
    const watchdogId = setTimeout(() => {
      setIsLoggingIn(false);
      setIsLoading(false);
      setError(
        "読み込みに時間がかかっています。画面を開き直すか、再度ログインをお試しください。"
      );
      setDebug((prev) => ({
        ...prev,
        liffStatus: `${prev.liffStatus}（ウォッチドッグにより中断）`,
      }));
    }, LOGIN_WATCHDOG_TIMEOUT_MS);

    setIsStandalone(isStandaloneDisplayMode());

    // 遷移中はローディング表示のままにする（finally でフォームを一瞬表示しないため）
    let redirecting = false;

    const init = async () => {
      try {
        // 既にログイン済み（クライアントセッションあり）なら、LIFF を初期化せずに戻す。
        // Cookie が無い・クライアントセッションが無い状態からの復帰口がないとループの出口が無くなる
        if (!justLoggedOut) {
          try {
            if (await redirectIfSessionExists()) {
              redirecting = true;
              setDebug((prev) => ({
                ...prev,
                liffStatus: "既存セッションで遷移",
                supabaseSession: "セッションあり",
              }));
              return;
            }
          } catch (err) {
            // セッション確認に失敗した場合は通常のログインフォーム（LIFF 自動ログイン含む）へ
            console.error("既存セッションの確認に失敗しました:", err);
          }
        }

        await initializeLiff();
        setIsLiffReady(true);

        // デバッグ情報を更新
        const loggedIn = liff.isLoggedIn();
        const token = liff.getAccessToken();
        setDebug((prev) => ({
          ...prev,
          liffStatus: "初期化成功",
          liffLoggedIn: String(loggedIn),
          accessToken: token ? `${token.substring(0, 8)}...` : "なし",
        }));

        // LINEログイン後のコールバック処理
        // （ログアウト直後は自動再ログインしない。ユーザーが明示的に
        //   「LINEでログイン」をタップすれば従来どおりログイン可能）
        if (isLiffLoggedIn() && !justLoggedOut) {
          setIsLoggingIn(true);
          setDebug((prev) => ({
            ...prev,
            liffStatus: "ログイン済み - 認証処理中...",
          }));

          const result = await loginWithLine();
          handleLoginResult(result);
          return;
        }

        // LIFF未ログインだが認証コールバックの可能性がある場合
        const params = new URLSearchParams(window.location.search);
        const authAttempted =
          sessionStorage.getItem("liff_auth_started") === "1";
        const hasCallbackParams =
          params.has("code") ||
          params.has("liffClientId") ||
          params.has("liffRedirectUri");

        if (hasCallbackParams || authAttempted) {
          setIsLoggingIn(true);
          setDebug((prev) => ({
            ...prev,
            liffStatus: `コールバック検知 (params=${hasCallbackParams}, flag=${authAttempted}) - 認証試行中...`,
          }));

          const result = await loginWithLine();
          handleLoginResult(result);
          return;
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "不明なエラー";
        console.error("LIFF初期化エラー:", err);
        // LINE の認証画面から戻った後の失敗も含め、保存した戻り先はここで使い終わりとする
        clearLoginReturnPath();
        setDebug((prev) => ({
          ...prev,
          liffStatus: `初期化失敗: ${message}`,
          error: message,
        }));
        // LIFF初期化失敗でもメール認証は使えるようにする
      } finally {
        if (!redirecting) setIsLoading(false);
      }
    };
    init().finally(() => clearTimeout(watchdogId));
    return () => clearTimeout(watchdogId);
  }, []);

  const handleLoginResult = (result: LoginResult) => {
    // LINE の認証画面へ移動中は、戻り先の Cookie を残したまま画面遷移を待つ
    if (result.isRedirectingToLine) return;

    if (result.success) {
      setDebug((prev) => ({
        ...prev,
        supabaseSession: "セッション作成済み",
        userSaveResult: result.userSaveResult || "成功",
        redirectTo: result.redirectTo,
        error: "",
      }));

      window.location.href = consumeLoginDestination(result.redirectTo);
    } else {
      clearLoginReturnPath();
      setIsLoggingIn(false);
      setIsLoading(false);
      const errorMsg = result.error || "ログインに失敗しました";
      setError(errorMsg);
      setDebug((prev) => ({
        ...prev,
        supabaseSession: "セッション未作成",
        userSaveResult: result.userSaveResult || "未実行",
        redirectTo: "遷移中止",
        error: errorMsg,
      }));

      if (window.location.search) {
        window.history.replaceState({}, "", window.location.pathname);
      }
    }
  };

  const handleLineLogin = async () => {
    if (!isLiffReady) return;

    if (liff.isLoggedIn()) {
      setIsLoggingIn(true);
      setDebug((prev) => ({
        ...prev,
        liffStatus: "ログイン済み - 認証処理中...",
      }));

      try {
        const result = await loginWithLine();
        handleLoginResult(result);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "不明なエラー";
        clearLoginReturnPath();
        setIsLoggingIn(false);
        setError(message);
        setDebug((prev) => ({ ...prev, error: message }));
      }
    } else {
      // redirectUri に ?redirect= は含めないため、戻り先は Cookie に保存して LINE の認証画面から戻った後に使う
      rememberLoginReturnPathForLineLogin();
      liff.login({ redirectUri: window.location.origin + "/login" });
    }
  };

  // メール/パスワードでログイン
  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError(null);

    if (!email.trim() || !password) {
      setEmailError("メールアドレスとパスワードを入力してください");
      return;
    }

    setIsEmailLogging(true);
    try {
      const { data, error: signInError } =
        await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });

      if (signInError) {
        clearLoginReturnPath();
        // 確認待ち（email_not_confirmed）はパスワード誤りと区別して案内する
        setEmailError(getEmailLoginErrorMessage(signInError));
        return;
      }

      // Cookie設定のためサーバーサイドで処理
      const res = await fetch("/api/auth/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token,
        }),
      });

      const result = await res.json();
      if (!res.ok) {
        clearLoginReturnPath();
        setEmailError(result.error || "ログインに失敗しました");
        return;
      }

      window.location.href = consumeLoginDestination(result.redirectTo);
    } catch {
      clearLoginReturnPath();
      setEmailError("ログインに失敗しました。再度お試しください。");
    } finally {
      setIsEmailLogging(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white">
        <Loading text="準備中..." />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-white px-6">
      <div className="w-full max-w-sm space-y-8">
        {/* ロゴ・タイトル */}
        <div className="text-center">
          <Image src="/app-icon.png" alt="Youth Baseball Team Hub" width={80} height={80} className="mx-auto" />
          <h1 className="mt-4 text-2xl font-bold text-gray-900">
            Youth Baseball
          </h1>
          <h2 className="text-2xl font-bold text-gray-900">Team Hub</h2>
          <p className="mt-2 text-sm text-gray-500">
            少年野球チーム管理をもっとスマートに
          </p>
        </div>

        {/* メール/パスワードログインフォーム */}
        <form onSubmit={handleEmailLogin} className="space-y-4">
          <Input
            label="メールアドレス"
            type="email"
            placeholder="example@email.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
          />
          <Input
            label="パスワード"
            type="password"
            placeholder="8文字以上"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
          />
          {emailError && (
            <p className="text-center text-sm text-red-600">{emailError}</p>
          )}
          <Button
            type="submit"
            size="lg"
            className="w-full"
            disabled={isEmailLogging}
          >
            {isEmailLogging ? (
              <div className="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent" />
            ) : null}
            ログイン
          </Button>
          <p className="text-center text-sm text-gray-500">
            アカウントをお持ちでない方は{" "}
            <Link href="/register" className="text-green-600 hover:underline font-medium">
              新規登録
            </Link>
          </p>
        </form>

        {/* 区切り線 */}
        <div className="flex items-center gap-4">
          <div className="h-px flex-1 bg-gray-200" />
          <span className="text-sm text-gray-400">または</span>
          <div className="h-px flex-1 bg-gray-200" />
        </div>

        {/* LINEログインボタン */}
        <div className="space-y-4">
          <Button
            variant="line"
            size="lg"
            className="w-full"
            onClick={handleLineLogin}
            disabled={!isLiffReady || isLoggingIn}
          >
            {isLoggingIn ? (
              <div className="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent" />
            ) : (
              <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor">
                <path d="M19.365 9.863c.349 0 .63.285.63.631 0 .345-.281.63-.63.63H17.61v1.125h1.755c.349 0 .63.283.63.63 0 .344-.281.629-.63.629h-2.386c-.345 0-.627-.285-.627-.629V8.108c0-.345.282-.63.63-.63h2.386c.346 0 .627.285.627.63 0 .349-.281.63-.63.63H17.61v1.125h1.755zm-3.855 3.016c0 .27-.174.51-.432.596-.064.021-.133.031-.199.031-.211 0-.391-.09-.51-.25l-2.443-3.317v2.94c0 .344-.279.629-.631.629-.346 0-.626-.285-.626-.629V8.108c0-.27.173-.51.43-.595.06-.023.136-.033.194-.033.195 0 .375.104.495.254l2.462 3.33V8.108c0-.345.282-.63.63-.63.345 0 .63.285.63.63v4.771zm-5.741 0c0 .344-.282.629-.631.629-.345 0-.627-.285-.627-.629V8.108c0-.345.282-.63.63-.63.346 0 .628.285.628.63v4.771zm-2.466.629H4.917c-.345 0-.63-.285-.63-.629V8.108c0-.345.285-.63.63-.63.348 0 .63.285.63.63v4.141h1.756c.348 0 .629.283.629.63 0 .344-.282.629-.629.629M24 10.314C24 4.943 18.615.572 12 .572S0 4.943 0 10.314c0 4.811 4.27 8.842 10.035 9.608.391.082.923.258 1.058.59.12.301.079.766.038 1.08l-.164 1.02c-.045.301-.24 1.186 1.049.645 1.291-.539 6.916-4.078 9.436-6.975C23.176 14.393 24 12.458 24 10.314" />
              </svg>
            )}
            LINEでログイン
          </Button>

          {/* iOS のホーム画面アプリでは LINE 認証のコールバックが Safari 側で開かれ、
              アプリ側にセッションが戻らないことがあるため、初回はメール・パスワードを案内する */}
          {isStandalone && (
            <p className="text-xs text-orange-600">
              ホーム画面アプリからの初回ログインは、メール・パスワードをご利用ください。
            </p>
          )}

          {error && (
            <p className="text-center text-sm text-red-600">{error}</p>
          )}

          <p className="text-center text-xs text-gray-400">
            ログインすることで
            <Link href={TERMS_PATH} className="underline hover:text-gray-600">
              利用規約
            </Link>
            ・
            <Link href={PRIVACY_PATH} className="underline hover:text-gray-600">
              プライバシーポリシー
            </Link>
            に同意したものとみなします
          </p>
        </div>

        {/* ホーム画面に追加（standalone 起動時は表示されない。Android はインストール、iOS は手順ガイド） */}
        <AddToHomeScreenButton />

        {/* デバッグ情報 */}
        {process.env.NODE_ENV === "development" && (
          <div className="rounded-lg border border-gray-200 bg-gray-50 p-4 text-xs text-gray-500 space-y-1">
            <p className="font-semibold text-gray-700">デバッグ情報</p>
            <p>
              LIFF ID:{" "}
              {(() => {
                const id = getLiffId();
                if (!id) return "未設定";
                return `${id.substring(0, 4)}****`;
              })()}
            </p>
            <p>LIFF状態: {debug.liffStatus}</p>
            <p>ボタン状態: {!isLiffReady || isLoggingIn ? "disabled" : "enabled"}</p>
            <p>ログイン済み(LIFF): {debug.liffLoggedIn}</p>
            <p>アクセストークン: {debug.accessToken}</p>
            <p>LINEアプリ内: {isLiffReady ? String(liff.isInClient()) : "N/A"}</p>
            <hr className="my-1 border-gray-200" />
            <p>Supabaseセッション: {debug.supabaseSession}</p>
            <p>usersテーブル保存: {debug.userSaveResult}</p>
            <p>遷移先: {debug.redirectTo}</p>
            {debug.error && (
              <p className="text-red-500">エラー: {debug.error}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
