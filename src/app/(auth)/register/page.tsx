"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loading } from "@/components/ui/loading";
import { supabase } from "@/lib/supabase/client";
import { getSafeRedirectPath } from "@/lib/utils/safe-redirect";
import { buildLoginPath, classifySignUpResult } from "@/lib/utils/auth-errors";
import { LegalLinks } from "@/components/features/legal/legal-links";
import { LEGAL_VERSION, PRIVACY_PATH, TERMS_PATH } from "@/lib/constants/legal";

/** フォーム下に出す案内（エラー、または登録完了でログインを促す案内） */
interface RegisterNotice {
  message: string;
  isSuccess: boolean;
  showLoginLink: boolean;
}

function RegisterForm() {
  const searchParams = useSearchParams();
  // サイト内の相対パスだけを受け付ける（外部 URL へのオープンリダイレクト防止）
  const redirectTo = getSafeRedirectPath(searchParams.get("redirect"));
  // 招待リンクから来た場合（/register?redirect=/invite/<code>）はログイン画面にも招待を引き継ぐ
  const loginPath = buildLoginPath(redirectTo);
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [phone, setPhone] = useState("");
  // 利用規約・プライバシーポリシーへの同意（チェックなしでは登録を送信しない）
  const [agreed, setAgreed] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [notice, setNotice] = useState<RegisterNotice | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const validate = (): boolean => {
    const errors: Record<string, string> = {};

    if (!displayName.trim()) {
      errors.displayName = "表示名を入力してください";
    }
    if (!email.trim()) {
      errors.email = "メールアドレスを入力してください";
    }
    if (!password) {
      errors.password = "パスワードを入力してください";
    } else if (password.length < 8) {
      errors.password = "パスワードは8文字以上で入力してください";
    }
    if (password !== passwordConfirm) {
      errors.passwordConfirm = "パスワードが一致しません";
    }
    if (!agreed) {
      errors.agreed = "利用規約とプライバシーポリシーへの同意が必要です";
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);

    if (!validate()) return;

    setIsSubmitting(true);
    try {
      // Supabase Authでユーザー作成
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            display_name: displayName.trim(),
            phone: phone.trim() || null,
            // 同意した日時と規約の版を記録する（user_metadata。DB のテーブルは増やさない）。
            // 本人が書き換えられる領域のため、同意の記録としてのみ使い、権限の判定には使わない
            terms_agreed_at: new Date().toISOString(),
            terms_version: LEGAL_VERSION,
          },
        },
      });

      // 登録済みのメールアドレス・セッションなし（Confirm email オン時の保険）・その他の失敗を振り分ける
      const outcome = classifySignUpResult({
        error: signUpError,
        hasSession: data.session !== null,
        identityCount: data.user?.identities?.length ?? null,
      });
      if (outcome.kind === "notice") {
        setNotice({
          message: outcome.message,
          isSuccess: outcome.isSuccess,
          showLoginLink: outcome.showLoginLink,
        });
        return;
      }
      if (!data.session) return;

      // Cookie設定 + usersテーブルINSERT
      const res = await fetch("/api/auth/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token,
          isSignUp: true,
        }),
      });

      const result = await res.json();
      if (!res.ok) {
        setNotice({
          message: result.error || "登録に失敗しました",
          isSuccess: false,
          showLoginLink: false,
        });
        return;
      }

      // redirectパラメータ（検証済み）がある場合はそちらに遷移、なければonboarding
      window.location.href = redirectTo ?? "/onboarding";
    } catch {
      setNotice({
        message: "登録に失敗しました。再度お試しください。",
        isSuccess: false,
        showLoginLink: false,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-white px-6">
      <div className="w-full max-w-sm space-y-8">
        <div className="text-center">
          <Image src="/app-icon.png" alt="Youth Baseball Team Hub" width={80} height={80} className="mx-auto" />
          <h1 className="mt-4 text-2xl font-bold text-gray-900">新規登録</h1>
          <p className="mt-2 text-sm text-gray-500">
            アカウントを作成してチームに参加しましょう
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            label="表示名"
            placeholder="山田 太郎"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            error={fieldErrors.displayName}
            autoComplete="name"
          />
          <Input
            label="メールアドレス"
            type="email"
            placeholder="example@email.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={fieldErrors.email}
            autoComplete="email"
          />
          <Input
            label="パスワード"
            type="password"
            placeholder="8文字以上"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={fieldErrors.password}
            autoComplete="new-password"
          />
          <Input
            label="パスワード（確認）"
            type="password"
            placeholder="もう一度入力してください"
            value={passwordConfirm}
            onChange={(e) => setPasswordConfirm(e.target.value)}
            error={fieldErrors.passwordConfirm}
            autoComplete="new-password"
          />
          <Input
            label="電話番号（任意）"
            type="tel"
            placeholder="090-1234-5678"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            autoComplete="tel"
          />

          <div>
            <label className="flex items-start gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                className="mt-0.5 h-5 w-5 shrink-0 rounded border-gray-300 accent-green-600"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
                aria-invalid={fieldErrors.agreed ? true : undefined}
                aria-describedby={fieldErrors.agreed ? "agreed-error" : undefined}
              />
              <span>
                <Link
                  href={TERMS_PATH}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-green-600 hover:underline"
                >
                  利用規約
                </Link>
                と
                <Link
                  href={PRIVACY_PATH}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-green-600 hover:underline"
                >
                  プライバシーポリシー
                </Link>
                に同意します
              </span>
            </label>
            {fieldErrors.agreed && (
              <p id="agreed-error" role="alert" className="mt-1 text-xs text-red-600">
                {fieldErrors.agreed}
              </p>
            )}
          </div>

          {notice && (
            <div className="space-y-1 text-center text-sm" role="alert">
              <p className={notice.isSuccess ? "text-green-700" : "text-red-600"}>
                {notice.message}
              </p>
              {notice.showLoginLink && (
                <Link
                  href={loginPath}
                  className="inline-flex items-center font-medium text-green-600 hover:underline"
                >
                  ログイン画面へ
                </Link>
              )}
            </div>
          )}

          <Button
            type="submit"
            size="lg"
            className="w-full"
            disabled={isSubmitting || !agreed}
          >
            {isSubmitting ? (
              <div className="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent" />
            ) : null}
            アカウントを作成
          </Button>

          <p className="text-center text-sm text-gray-500">
            既にアカウントをお持ちの方は{" "}
            <Link href={loginPath} className="text-green-600 hover:underline font-medium">
              ログイン
            </Link>
          </p>
        </form>

        <LegalLinks newTab />
      </div>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={<Loading className="min-h-screen" />}>
      <RegisterForm />
    </Suspense>
  );
}
