"use client";

import { useId, useSyncExternalStore } from "react";

// アプリの URL（現在のオリジン）はページ表示中に変わらないため購読は不要
const subscribeNothing = () => () => {};
const getAppUrl = () => window.location.origin;
const getServerAppUrl = () => "";

/**
 * 参加登録の完了後に出す「次回からのログイン方法」の案内
 *
 * アプリの URL は window.location.origin を使う。ログイン状態（Cookie・localStorage）は
 * オリジンごとに保存されるため、いま開いているオリジンを案内するのが確実。
 *
 * @param awaitingApproval 承認待ちのとき true。承認前にアプリの URL を開いてもチームの機能は
 *   使えないため、「承認後は」と案内し、承認前に開いた場合は承認待ちの画面が表示されることを添える
 * @param onInvitePage 招待ページで表示するとき true（「この招待リンク」と案内する）。
 *   ログイン後の承認待ち画面（/pending）など、招待リンク以外から開いた画面では false
 */
export function NextLoginGuide({
  awaitingApproval = false,
  onInvitePage = true,
}: {
  awaitingApproval?: boolean;
  onInvitePage?: boolean;
}) {
  const appUrl = useSyncExternalStore(subscribeNothing, getAppUrl, getServerAppUrl);
  const titleId = useId();

  return (
    <section
      aria-labelledby={titleId}
      className="w-full rounded-xl border border-gray-200 bg-gray-50 p-4 text-left"
    >
      <h3 id={titleId} className="text-sm font-bold text-gray-900">
        次回からのログイン方法
      </h3>
      <p className="mt-2 text-sm text-gray-600">
        {awaitingApproval ? "承認後は、" : "次回からは、"}
        下のアプリのURLを開いてください。ホーム画面に追加するか、ブックマークしておくと便利です。
      </p>
      {appUrl && (
        <p className="mt-2 select-all break-all rounded-lg border border-gray-200 bg-white px-3 py-2 font-mono text-sm text-gray-900">
          {appUrl}
        </p>
      )}
      <p className="mt-2 text-sm text-gray-600">
        {onInvitePage ? "この招待リンク" : "招待リンク"}からもログインできます。
        {awaitingApproval &&
          "承認前にアプリのURLや招待リンクを開いた場合は、この承認待ちの画面が表示されます。"}
      </p>
    </section>
  );
}
