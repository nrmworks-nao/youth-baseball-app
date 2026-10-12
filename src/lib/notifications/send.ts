import { supabase } from "@/lib/supabase/client";

/**
 * クライアントサイドからLINE通知+アプリ内通知を送信するヘルパー
 * サーバーサイドAPI (/api/notifications/line) を呼び出す
 * 失敗してもエラーを投げない（メイン処理を中断しない）
 */
export async function sendNotification(params: {
  team_id: string;
  notification_type: string;
  title: string;
  message_body?: string;
  link?: string;
  /** 通知の参照先（例: "post"）。詳細画面から該当通知を特定して既読化するために使う */
  reference_type?: string;
  /** 参照先レコードの ID（UUID） */
  reference_id?: string;
  target_user_ids?: string[];
  meta?: {
    author_name?: string;
    event_title?: string;
    amount?: number;
    product_name?: string;
    comment?: string;
    opponent_team?: string;
    player_name?: string;
    badge_category?: string;
  };
}): Promise<void> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const token = session?.access_token;

    await fetch("/api/notifications/line", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(params),
    });
  } catch (err) {
    console.error("通知送信エラー:", err);
    // 通知送信失敗はメイン処理を中断しない
  }
}
