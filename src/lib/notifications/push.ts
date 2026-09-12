import { callApi } from "@/lib/supabase/api-client";

/** プッシュ通知の種類（個人の通知設定のカテゴリに対応: post → 連絡、event → 予定） */
export type PushNotificationType = "post" | "event";

/**
 * クライアントサイドからチームのメンバーへ Web Push 通知を送るヘルパー
 * サーバーサイド API（/api/push/send）を呼び出す。送信者本人には送られない。
 * 失敗してもエラーを投げない（投稿・イベント保存などのメイン処理を中断しない）
 */
export async function sendPushNotification(params: {
  teamId: string;
  title: string;
  body: string;
  /** タップ時の遷移先（アプリ内のパス） */
  url: string;
  /** 同じ tag の通知は上書きされる（例: post-<id>、event-<id>） */
  tag?: string;
  notificationType?: PushNotificationType;
}): Promise<void> {
  try {
    await callApi("/api/push/send", "POST", params, "プッシュ通知の送信に失敗しました");
  } catch (err) {
    console.error("プッシュ通知送信エラー:", err);
    // プッシュ通知の失敗はメイン処理を中断しない
  }
}
