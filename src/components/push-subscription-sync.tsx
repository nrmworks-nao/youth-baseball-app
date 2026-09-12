"use client";

import { useEffect } from "react";
import { useCurrentTeam } from "@/hooks/useCurrentTeam";
import { syncPushSubscription } from "@/lib/push/client";

/**
 * 通知を許可済みの端末で、Web Push の購読をサーバー（push_subscriptions）と同期する
 * - 認証後のメインエリアで一度だけ実行し、チームを切り替えたら現在のチームに付け替える
 * - 未許可（default）の端末では何もしない（許可は通知画面のバナーからユーザーが選ぶ）
 * - 非対応環境・失敗時は静かに無視する（アプリの動作には影響させない）
 */
export function PushSubscriptionSync() {
  const { currentTeam } = useCurrentTeam();
  const teamId = currentTeam?.id ?? null;

  useEffect(() => {
    if (!teamId) return;
    syncPushSubscription(teamId).catch(() => {
      // プッシュ通知に対応していない環境や登録失敗ではアプリの動作に影響させない
    });
  }, [teamId]);

  return null;
}
