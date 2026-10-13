import { getMyChildLinks, invalidateMyProfile } from "@/lib/supabase/my-data";
import type { ChildWithTeam, NotificationSettings, Player } from "@/types";

/** プロフィール更新（API経由） */
export async function updateProfile(
  userId: string,
  data: {
    display_name?: string;
    phone?: string;
    avatar_url?: string;
  }
): Promise<void> {
  const res = await fetch("/api/users/profile", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId, ...data }),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || "プロフィール更新に失敗しました");
  }
  invalidateMyProfile();
}

/**
 * 自分の子供一覧取得（全チーム横断）
 * 画面をまたいで共有する（my-data.ts。取得済みなら問い合わせない）
 */
export async function getMyAllChildren(userId: string): Promise<ChildWithTeam[]> {
  const links = await getMyChildLinks(userId);
  return links
    .filter((link): link is typeof link & { players: Player } => link.players !== null)
    .map((link) => ({
      player: link.players,
      team_name: link.teams?.name || "",
      team_id: link.team_id,
      relationship: link.relationship ?? undefined,
      user_child_id: link.id,
    }));
}

/** 通知設定更新（API経由） */
export async function updateNotificationSettings(
  userId: string,
  settings: NotificationSettings
): Promise<void> {
  const res = await fetch("/api/users/profile", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId, notification_settings: settings }),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || "通知設定の更新に失敗しました");
  }
  invalidateMyProfile();
}

// 注: 子供の追加・更新は /api/users/children（Bearer 認証必須）を
// 各ページから直接呼び出す。旧ヘルパー addChild / updateChild は
// 呼び出し元ゼロのデッドコードであり、認証ヘッダを持たない古い
// API 契約のまま残すと誤用リスクになるため削除済み
