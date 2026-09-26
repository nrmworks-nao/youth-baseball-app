import type { ReactNode } from "react";
import { NextLoginGuide } from "@/components/features/auth/next-login-guide";

/**
 * チームへの参加申請が承認待ちのときの画面
 *
 * 招待ページ（参加申請の直後・承認待ちの人が招待リンクを開いたとき）と、
 * ログイン後の承認待ち画面（/pending）で共通して使う。
 *
 * @param teamNames 承認待ちのチーム名（取得できない場合は空配列。チーム名の行を出さない）
 * @param onInvitePage 招待ページで表示するとき true（次回からのログイン方法の案内の文言が変わる）
 * @param actions 案内の下に置く操作（承認状況の再確認・ログアウト等）
 */
export function PendingApprovalNotice({
  teamNames,
  onInvitePage,
  actions,
}: {
  teamNames: readonly string[];
  onInvitePage: boolean;
  actions?: ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-white px-4 py-8">
      <div className="w-full max-w-sm text-center">
        <div className="mb-4 flex h-16 w-16 mx-auto items-center justify-center rounded-full bg-yellow-100">
          <svg
            className="h-8 w-8 text-yellow-600"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={1.5}
            stroke="currentColor"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"
            />
          </svg>
        </div>
        <h1 className="mb-2 text-lg font-bold text-gray-900">承認待ち</h1>
        {teamNames.length > 0 && (
          <p className="mb-2 break-words text-sm font-medium text-gray-900">
            {teamNames.map((name) => `「${name}」`).join("")}への参加を申請中です。
          </p>
        )}
        <p className="text-sm text-gray-600">
          チーム管理者の承認をお待ちください。
          <br />
          承認されると、チームの機能をご利用いただけます。
        </p>
        <div className="mt-6">
          <NextLoginGuide awaitingApproval onInvitePage={onInvitePage} />
        </div>
        {actions && <div className="mt-6 space-y-3">{actions}</div>}
      </div>
    </div>
  );
}
