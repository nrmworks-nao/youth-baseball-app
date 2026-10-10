/**
 * 家族（同じ選手に紐づく他の保護者）の判定
 *
 * 「家族」= 現在のチームで、ログインユーザーと同じ player_id を user_children で共有している
 * 他のユーザー（自分は除く・在籍中〔team_members.is_active = true〕のみ）。
 * DB 側の判定は is_family_guardian（20261010000001）で、ここは画面表示用の同じ判定。
 */

export interface FamilyGuardian {
  user_id: string;
  display_name: string;
}

/** 表示名が取れなかった家族の表示 */
export const FAMILY_GUARDIAN_FALLBACK_NAME = "保護者";

/**
 * 家族の一覧を組み立てる（重複排除・表示名順）
 *
 * @param userId ログインユーザー
 * @param links 現在のチームの user_children（自分の行も含めてよい）
 * @param activeUserIds 現在のチームに在籍中のユーザー
 * @param displayNames user_id → 表示名
 */
export function pickFamilyGuardians(params: {
  userId: string;
  links: ReadonlyArray<{ user_id: string; player_id: string | null }>;
  activeUserIds: ReadonlySet<string>;
  displayNames: ReadonlyMap<string, string>;
}): FamilyGuardian[] {
  const { userId, links, activeUserIds, displayNames } = params;
  const myPlayerIds = new Set(
    links
      .filter((l) => l.user_id === userId && l.player_id !== null)
      .map((l) => l.player_id as string)
  );
  if (myPlayerIds.size === 0 || !activeUserIds.has(userId)) return [];

  const familyIds = new Set<string>();
  for (const l of links) {
    if (l.user_id === userId || l.player_id === null) continue;
    if (!myPlayerIds.has(l.player_id)) continue;
    if (!activeUserIds.has(l.user_id)) continue;
    familyIds.add(l.user_id);
  }

  return [...familyIds]
    .map((id) => ({
      user_id: id,
      display_name: displayNames.get(id) || FAMILY_GUARDIAN_FALLBACK_NAME,
    }))
    .sort(
      (a, b) =>
        a.display_name.localeCompare(b.display_name, "ja") || a.user_id.localeCompare(b.user_id)
    );
}
