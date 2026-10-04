import { getRoleLabel } from "@/lib/utils/roles";
import { PLAYER_TASK_UNKNOWN_USER_LABEL } from "@/lib/supabase/queries/player-tasks";
import type { PermissionGroup, UserSummary } from "@/types";

/**
 * 課題・コメントの「誰が」の表示（例: "山田 太郎（監督）"）。
 * 名前が取得できなければ「退会したメンバー」、在籍中でなく役割が分からなければ名前だけにする。
 */
export function formatTaskPerson(
  user: UserSummary | null | undefined,
  role: PermissionGroup | null | undefined
): string {
  const name = user?.display_name || PLAYER_TASK_UNKNOWN_USER_LABEL;
  return role ? `${name}（${getRoleLabel(role)}）` : name;
}
