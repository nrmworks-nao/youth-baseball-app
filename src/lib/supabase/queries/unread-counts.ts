import { supabase } from "@/lib/supabase/client";

/** ヘッダーのベル（未読通知）と連絡タブ（未読連絡）の件数 */
export interface UnreadCounts {
  notifications: number;
  posts: number;
}

/** RPC の戻り値を件数に直す（数でないものは 0） */
export function toUnreadCounts(data: unknown): UnreadCounts {
  const row = (data ?? {}) as Record<string, unknown>;
  const toCount = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0;
  return {
    notifications: toCount(row.notifications),
    posts: toCount(row.posts),
  };
}

/**
 * 未読通知件数と未読連絡件数を 1 回のリクエストで取得する（DB 関数 get_unread_counts、SECURITY INVOKER。ADR-0113）。
 *
 * - 通知: 自分の is_read = false の通知（チームを問わない）
 * - 連絡: teamId の連絡のうち、自分の既読（post_read_status）がないもの。teamId が null なら 0
 *
 * 対象は呼び出した人（auth.uid()）で、RLS がそのまま効く（他人の通知・他チームの連絡は数えられない）。
 * レイアウトがページの読み込み・アプリに戻ったとき・既読にした直後・表示中の 60 秒ごとに呼ぶ
 */
export async function getUnreadCounts(
  teamId: string | null
): Promise<UnreadCounts> {
  const { data, error } = await supabase.rpc("get_unread_counts", {
    p_team_id: teamId,
  });
  if (error) throw error;
  return toUnreadCounts(data);
}
