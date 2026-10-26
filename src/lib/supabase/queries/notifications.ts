import { supabase } from "@/lib/supabase/client";
import { subscribeRealtimeChannel } from "@/lib/supabase/realtime-channel";
import type { RealtimeHandlers } from "@/lib/utils/realtime-refresh";
import type { AppNotification, TeamLineConfig } from "@/types";

// === 通知 ===

/** 通知の既読状態が変わったことを知らせるイベント名（ヘッダーのベルの件数を即時更新する） */
export const NOTIFICATIONS_UPDATED_EVENT = "notifications:updated";

/** 既読状態の更新成功を通知する（サーバー実行時は何もしない） */
function dispatchNotificationsUpdated() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(NOTIFICATIONS_UPDATED_EVENT));
}

/** 通知一覧取得 */
export async function getNotifications(userId: string, limit = 50) {
  const { data, error } = await supabase
    .from("notifications")
    .select("id, team_id, user_id, title, body, notification_type, reference_type, reference_id, is_read, read_at, link, is_sent_line, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data as AppNotification[];
}

/** 未読通知数取得 */
export async function getUnreadNotificationCount(userId: string) {
  const { count, error } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("is_read", false);
  if (error) throw error;
  return count ?? 0;
}

/**
 * 自分の通知の追加・更新（既読など）を Realtime で購読する（ヘッダーの未読通知件数用。ADR-0113）。
 * notifications は publication supabase_realtime に入っており（20261026000001）、Realtime は購読者ごとに
 * RLS（user_id = auth.uid()）を確かめてから届けるため、他人の通知の変更は届かない
 */
export function subscribeToMyNotificationChanges(
  userId: string,
  handlers: RealtimeHandlers
): () => void {
  const filter = `user_id=eq.${userId}`;
  return subscribeRealtimeChannel(
    `unread-notifications:${userId}`,
    {},
    (channel, onChange) =>
      channel
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter }, onChange)
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "notifications", filter }, onChange),
    handlers
  );
}

/** 通知を既読にする */
export async function markNotificationAsRead(notificationId: string) {
  const { error } = await supabase
    .from("notifications")
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq("id", notificationId);
  if (error) throw error;
  dispatchNotificationsUpdated();
}

/** 全通知を既読にする */
export async function markAllNotificationsAsRead(userId: string) {
  const { error } = await supabase
    .from("notifications")
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("is_read", false);
  if (error) throw error;
  dispatchNotificationsUpdated();
}

/**
 * 連絡（投稿）の通知を既読にする（連絡詳細を表示したとき）
 * reference_id で特定できない既存通知も拾えるよう、link（/posts/{postId}）でも突き合わせる
 */
export async function markPostNotificationsAsRead(userId: string, postId: string) {
  const { error } = await supabase
    .from("notifications")
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("is_read", false)
    .eq("notification_type", "post")
    // link 値は "/" を含むためダブルクォートで囲む
    .or(`reference_id.eq.${postId},link.eq."/posts/${postId}"`);
  if (error) throw error;
  dispatchNotificationsUpdated();
}

/** 通知作成 */
export async function createNotification(data: {
  team_id?: string;
  user_id: string;
  title: string;
  body?: string;
  notification_type: string;
  reference_type?: string;
  reference_id?: string;
  link?: string;
}) {
  const { data: notification, error } = await supabase
    .from("notifications")
    .insert(data)
    .select()
    .single();
  if (error) throw error;
  return notification as AppNotification;
}

// === LINE連携設定 ===

/** LINE設定取得 */
export async function getTeamLineConfig(teamId: string) {
  const { data, error } = await supabase
    .from("team_line_config")
    .select("*")
    .eq("team_id", teamId)
    .single();
  if (error && error.code !== "PGRST116") throw error;
  return data as TeamLineConfig | null;
}

/** LINE設定作成/更新 */
export async function upsertTeamLineConfig(data: {
  team_id: string;
  line_channel_id?: string;
  line_channel_secret?: string;
  line_channel_access_token?: string;
  line_group_id?: string | null;
  liff_id?: string;
  is_active?: boolean;
  notify_post?: boolean;
  notify_event?: boolean;
  notify_payment?: boolean;
  notify_shop?: boolean;
  batch_mode?: boolean;
}) {
  const { data: config, error } = await supabase
    .from("team_line_config")
    .upsert(data, { onConflict: "team_id" })
    .select()
    .single();
  if (error) throw error;
  return config as TeamLineConfig;
}
