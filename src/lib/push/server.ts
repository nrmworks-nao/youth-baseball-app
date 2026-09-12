/**
 * Web Push 送信のサーバー側ヘルパー（service_role 専用。API Route / Cron から使う）
 *
 * - VAPID の秘密鍵（VAPID_PRIVATE_KEY）で署名して各購読の push サービスへ送る。
 * - 送信先はチームの在籍メンバーの購読に限定する（退団後に残った購読へは送らない）。
 * - 個人の通知設定（users.notification_settings、F-NOTIF-002）で該当カテゴリを
 *   オフにしているユーザーには送らない（LINE / アプリ内通知と同じ扱い）。
 * - push サービスが 404 / 410 を返した購読（ブラウザ側で解除済み）は削除する。
 * - 送信失敗はログに残すだけで例外にしない（本体の処理を止めない）。
 */

import webpush from "web-push";
import type { SupabaseClient } from "@supabase/supabase-js";

/** 通知ペイロード（public/sw.js の push ハンドラが読む形式） */
export interface PushPayload {
  title: string;
  body: string;
  /** タップ時の遷移先（アプリ内のパス） */
  url: string;
  /** 同じ tag の通知は上書きされる（同じ連絡・イベントの更新が積み上がらないようにする） */
  tag?: string;
}

export interface PushSendResult {
  /** 送信した購読数 */
  sent: number;
  /** 送信に失敗した購読数（削除した購読を含まない） */
  failed: number;
  /** 解除済みとして削除した購読数 */
  removed: number;
}

/** 通知タイプ → 個人通知設定キー（/api/notifications/line と同じ対応） */
export const PUSH_TYPE_TO_SETTING_KEY: Record<string, string> = {
  post: "post",
  event: "schedule",
};

/** 通知の保持期間（push サービス側でオフライン端末向けに保持する秒数） */
const PUSH_TTL_SECONDS = 60 * 60 * 24;

interface SubscriptionRow {
  id: string;
  user_id: string;
  endpoint: string;
  keys_p256dh: string;
  keys_auth: string;
}

let vapidConfigured = false;

/** VAPID キーが設定されていれば web-push に登録して true を返す（未設定なら false） */
export function ensurePushConfigured(): boolean {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return false;
  if (!vapidConfigured) {
    // 連絡先は mailto: か https: の URL。未設定ならアプリ URL を使う
    const subject =
      process.env.VAPID_SUBJECT || process.env.NEXT_PUBLIC_APP_URL || "mailto:admin@example.com";
    webpush.setVapidDetails(subject, publicKey, privateKey);
    vapidConfigured = true;
  }
  return true;
}

/** push サービスのエラーから HTTP ステータスを取り出す（web-push の WebPushError） */
function getStatusCode(err: unknown): number | null {
  if (typeof err === "object" && err !== null && "statusCode" in err) {
    const code = (err as { statusCode: unknown }).statusCode;
    return typeof code === "number" ? code : null;
  }
  return null;
}

/**
 * チームのメンバーへプッシュ通知を送る
 * @param excludeUserIds 送らないユーザー（投稿者・編集者本人など）
 * @param settingKey 個人通知設定のキー（post / schedule など。指定時は false のユーザーを除外）
 */
export async function sendTeamPush(
  supabaseAdmin: SupabaseClient,
  options: {
    teamId: string;
    payload: PushPayload;
    excludeUserIds?: string[];
    settingKey?: string;
  }
): Promise<PushSendResult> {
  const result: PushSendResult = { sent: 0, failed: 0, removed: 0 };
  if (!ensurePushConfigured()) return result;

  const { teamId, payload, settingKey } = options;
  const excluded = new Set(options.excludeUserIds ?? []);

  // 送信先はチームの在籍メンバーに限定する
  const { data: members, error: membersError } = await supabaseAdmin
    .from("team_members")
    .select("user_id")
    .eq("team_id", teamId)
    .eq("is_active", true);
  if (membersError) {
    console.error("プッシュ通知: メンバー取得エラー:", membersError);
    return result;
  }
  let recipientIds = (members ?? [])
    .map((m: { user_id: string }) => m.user_id)
    .filter((id) => !excluded.has(id));
  if (recipientIds.length === 0) return result;

  // 個人の通知設定で該当カテゴリをオフにしているユーザーを除外する
  if (settingKey) {
    const { data: userSettings } = await supabaseAdmin
      .from("users")
      .select("id, notification_settings")
      .in("id", recipientIds);
    const disabled = new Set(
      ((userSettings ?? []) as { id: string; notification_settings: Record<string, boolean> | null }[])
        .filter((u) => u.notification_settings?.[settingKey] === false)
        .map((u) => u.id)
    );
    recipientIds = recipientIds.filter((id) => !disabled.has(id));
    if (recipientIds.length === 0) return result;
  }

  const { data: subscriptions, error: subsError } = await supabaseAdmin
    .from("push_subscriptions")
    .select("id, user_id, endpoint, keys_p256dh, keys_auth")
    .eq("team_id", teamId)
    .in("user_id", recipientIds);
  if (subsError) {
    console.error("プッシュ通知: 購読取得エラー:", subsError);
    return result;
  }
  const rows = (subscriptions ?? []) as SubscriptionRow[];
  if (rows.length === 0) return result;

  const body = JSON.stringify(payload);
  const goneIds: string[] = [];

  await Promise.all(
    rows.map(async (row) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: row.endpoint,
            keys: { p256dh: row.keys_p256dh, auth: row.keys_auth },
          },
          body,
          { TTL: PUSH_TTL_SECONDS }
        );
        result.sent += 1;
      } catch (err) {
        const status = getStatusCode(err);
        // 404 / 410: ブラウザ側で購読が解除済み。DB から削除する
        if (status === 404 || status === 410) {
          goneIds.push(row.id);
          return;
        }
        result.failed += 1;
        console.error(`プッシュ通知送信エラー (status=${status ?? "unknown"}):`, err);
      }
    })
  );

  if (goneIds.length > 0) {
    const { error: deleteError } = await supabaseAdmin
      .from("push_subscriptions")
      .delete()
      .in("id", goneIds);
    if (deleteError) {
      console.error("プッシュ通知: 解除済み購読の削除エラー:", deleteError);
    } else {
      result.removed = goneIds.length;
    }
  }

  return result;
}
