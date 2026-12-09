"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase/client";
import { ROLE_OPTIONS } from "@/lib/utils/roles";
import { Loading } from "@/components/ui/loading";
import { ErrorDisplay } from "@/components/ui/error-display";
import {
  ONBOARDING_PATH,
  isMembershipStateRow,
  resolveMembershipDestination,
} from "@/lib/utils/invite-membership";

type Step = "team" | "role";

/** セッション復元の試行回数と間隔（リロード直後・バックグラウンド復帰直後のタイミング対策） */
const SESSION_CHECK_MAX_ATTEMPTS = 3;
const SESSION_CHECK_RETRY_DELAY_MS = 1000;

export default function OnboardingPage() {
  const [step, setStep] = useState<Step>("team");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  // 所属状況の確認が済むまでフォームを出さない（在籍中・承認待ちの人にチーム作成フォームを一瞬見せない）
  const [isCheckingMembership, setIsCheckingMembership] = useState(true);
  const [membershipCheckFailed, setMembershipCheckFailed] = useState(false);
  const [teamData, setTeamData] = useState({
    name: "",
    region: "",
    league: "",
  });
  const [permissionGroup, setPermissionGroup] = useState("director");

  useEffect(() => {
    let cancelled = false;
    let retryCount = 0;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    // セッションの復元は複数回試してから判断する。
    // Middleware（認証 Cookie あり）を通過してここに来ても、リロード直後やバックグラウンド復帰直後は
    // クライアントセッションの復元・トークン更新が間に合わず getSession() が null を返すことがあり、
    // 即座に /login へ飛ばすと iOS PWA でログイン画面へ戻され続けるループの一因になっていた
    const checkSession = async () => {
      let session: Session | null = null;
      try {
        const { data, error } = await supabase.auth.getSession();
        if (!error) session = data.session;
      } catch {
        // 通信失敗などは再試行で吸収する
      }
      if (cancelled) return;

      if (session?.user) {
        setUserId(session.user.id);

        // 在籍中のチームがあれば /home、在籍中のチームがなく参加申請の承認待ちがあれば承認待ち画面へ移動する。
        // 自分の行は在籍状態にかかわらず RLS（team_members_select_own）で閲覧できる
        const { data: memberships, error: membershipsError } = await supabase
          .from("team_members")
          .select("is_active, left_at")
          .eq("user_id", session.user.id);
        if (cancelled) return;

        if (membershipsError) {
          // 所属状況が分からないままチーム作成フォームを出すと、在籍中・承認待ちの人に
          // 作成できないフォームを見せることになる（チーム作成 API 側でも所属を確認して 409 で拒否する）ため、再試行させる
          setMembershipCheckFailed(true);
          setIsCheckingMembership(false);
          return;
        }
        const destination = resolveMembershipDestination(
          (memberships ?? []).filter(isMembershipStateRow)
        );
        if (destination !== ONBOARDING_PATH) {
          // 戻るボタンでチーム作成に戻らないよう replace（遷移が終わるまでローディング表示のまま）
          window.location.replace(destination);
          return;
        }
        setIsCheckingMembership(false);
        return;
      }

      retryCount += 1;
      if (retryCount < SESSION_CHECK_MAX_ATTEMPTS) {
        retryTimer = setTimeout(checkSession, SESSION_CHECK_RETRY_DELAY_MS);
        return;
      }
      // 再試行しても復元できない → 本当に未ログイン
      window.location.href = "/login";
    };

    checkSession();
    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, []);

  const handleCreateTeam = async () => {
    if (!teamData.name.trim()) return;
    if (!userId) {
      setErrorMessage("ログインが必要です。再度ログインしてください。");
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      // 認証トークンを付与（API 側でトークンからリクエスタを解決する。body の userId は送らない）。
      // トークンは自動更新されるため、送信の直前に取得する
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const accessToken = session?.access_token;
      if (!accessToken) {
        setErrorMessage("ログインが必要です。再度ログインしてください。");
        return;
      }

      const res = await fetch("/api/teams/create", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          name: teamData.name,
          region: teamData.region,
          league: teamData.league,
          permissionGroup,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        setErrorMessage(data.error || "チームの作成に失敗しました");
        return;
      }

      window.location.href = "/home";
    } catch (error) {
      console.error("チーム作成エラー:", error);
      setErrorMessage(
        "ネットワークエラーが発生しました。接続を確認してもう一度お試しください。"
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isCheckingMembership) return <Loading className="min-h-screen" />;

  if (membershipCheckFailed) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white px-4">
        <ErrorDisplay
          message="参加状況の確認に失敗しました。時間をおいて再度お試しください。"
          onRetry={() => window.location.reload()}
        />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-white">
      {/* ヘッダー */}
      <header className="border-b border-gray-100 px-4 py-3">
        <h1 className="text-lg font-bold text-gray-900">チームを作成</h1>
        <p className="text-xs text-gray-500">
          新しいチームを作成して始めましょう
        </p>
      </header>

      <div className="flex-1 px-4 py-6">
        {errorMessage && (
          <div className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">
            {errorMessage}
          </div>
        )}

        {step === "team" && (
          <div className="space-y-5">
            <Input
              id="team-name"
              label="チーム名"
              placeholder="例: 〇〇少年野球クラブ"
              value={teamData.name}
              onChange={(e) =>
                setTeamData({ ...teamData, name: e.target.value })
              }
            />
            <Input
              id="region"
              label="地域"
              placeholder="例: 東京都世田谷区"
              value={teamData.region}
              onChange={(e) =>
                setTeamData({ ...teamData, region: e.target.value })
              }
            />
            <Input
              id="league"
              label="所属リーグ（任意）"
              placeholder="例: 世田谷区少年野球連盟"
              value={teamData.league}
              onChange={(e) =>
                setTeamData({ ...teamData, league: e.target.value })
              }
            />

            <Button
              className="w-full"
              size="lg"
              onClick={() => setStep("role")}
              disabled={!teamData.name.trim()}
            >
              次へ
            </Button>
          </div>
        )}

        {step === "role" && (
          <div className="space-y-5">
            <Select
              id="permission-group"
              label="あなたの役割"
              options={ROLE_OPTIONS}
              value={permissionGroup}
              onChange={(e) => setPermissionGroup(e.target.value)}
            />

            <p className="text-xs text-gray-500">
              チーム作成者と役員（監督・会長・副会長）にはチーム管理者権限が自動で付与されます。役割はチーム内での立場を表します。
            </p>

            <p className="text-xs text-gray-500">
              作成したチームは、招待リンクからの参加にチーム管理者の承認が必要な設定で始まります（チーム設定で変更できます）。
            </p>

            <div className="flex gap-3">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => setStep("team")}
              >
                戻る
              </Button>
              <Button
                className="flex-1"
                size="lg"
                onClick={handleCreateTeam}
                disabled={isSubmitting}
              >
                {isSubmitting ? "作成中..." : "チームを作成"}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
