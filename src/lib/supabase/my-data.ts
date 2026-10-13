import { supabase } from "@/lib/supabase/client";
import { createAuthUserReader, type AuthClaimsUser } from "@/lib/supabase/auth-claims";
import { createSessionCache } from "@/lib/supabase/session-cache";
import type { Player, User } from "@/types";

/**
 * ログイン中のユーザー自身のデータ（ユーザー ID・プロフィール・子供）を、画面の移動や部品の mount の
 * たびに Supabase へ問い合わせ直さず、1 回の取得結果を共有して使う（ブラウザ専用）。
 *
 * - ユーザー ID は getClaims()（JWT の署名をローカルで検証。/auth/v1/user へ問い合わせない）
 * - プロフィール（users）・子供（user_children）は session-cache.ts で共有する
 * - 次の操作のあとは invalidateMyProfile() / invalidateMyChildren() で捨てて取り直す:
 *   プロフィール編集、子供（選手）の追加・編集・削除・保護者の紐づけ変更、チームへの参加
 * - ログアウト・別ユーザーでのログインで、前のユーザーの結果を全部捨てる
 * - 所属チーム（team_members）は current-team.ts のストア（useCurrentTeam）で共有している
 */

/** ほかの人による変更（監督が子供の情報を直したなど）を長く残さないための保険 */
const MY_DATA_TTL_MS = 30 * 60 * 1000;

/**
 * ログイン中のユーザー（ID・トークン発行時点のメール・表示名）。未ログインなら null。
 * 同時に呼ばれた分は 1 回の getClaims() にまとめる。
 */
export const getAuthUser: () => Promise<AuthClaimsUser | null> = createAuthUserReader(
  () => supabase.auth
);

/** 自分の子供の紐づけ（user_children）と選手情報。チームをまたいで全部 */
export interface MyChildLink {
  id: string;
  user_id: string;
  player_id: string;
  team_id: string;
  relationship: string | null;
  created_at: string;
  players: Player | null;
  teams: { name: string } | null;
}

const profileCache = createSessionCache<User>({ ttlMs: MY_DATA_TTL_MS });
const childrenCache = createSessionCache<MyChildLink[]>({ ttlMs: MY_DATA_TTL_MS });

let authWatching = false;
let watchedUserId: string | null | undefined;

/** ログアウト・別ユーザーでのログインで、前のユーザーのキャッシュを捨てる */
function watchAuthUser() {
  if (authWatching || typeof window === "undefined") return;
  authWatching = true;
  // コールバック内で supabase の処理を await しないこと
  supabase.auth.onAuthStateChange((_event, session) => {
    const userId = session?.user.id ?? null;
    if (watchedUserId !== undefined && watchedUserId !== userId) {
      profileCache.invalidate();
      childrenCache.invalidate();
    }
    watchedUserId = userId;
  });
}

/** 自分のプロフィール（users の行）。取得済みなら問い合わせない */
export function getMyProfile(userId: string): Promise<User> {
  watchAuthUser();
  return profileCache.get(userId, async () => {
    const { data, error } = await supabase.from("users").select("*").eq("id", userId).single();
    if (error) throw error;
    return data as User;
  });
}

/** 自分の子供（全チーム分）。取得済みなら問い合わせない */
export function getMyChildLinks(userId: string): Promise<MyChildLink[]> {
  watchAuthUser();
  return childrenCache.get(userId, async () => {
    const { data, error } = await supabase
      .from("user_children")
      .select("*, players(*), teams:team_id(name)")
      .eq("user_id", userId);
    if (error) throw error;
    return (data ?? []) as MyChildLink[];
  });
}

/** 指定チームの自分の子供 */
export async function getMyChildLinksInTeam(userId: string, teamId: string): Promise<MyChildLink[]> {
  const links = await getMyChildLinks(userId);
  return links.filter((link) => link.team_id === teamId);
}

/** 指定チームの自分の子供の選手 ID（重複なし） */
export async function getMyChildPlayerIds(userId: string, teamId: string): Promise<string[]> {
  const links = await getMyChildLinksInTeam(userId, teamId);
  return [...new Set(links.map((link) => link.player_id))];
}

/** 自分のプロフィールのキャッシュを捨てたときに window へ送るイベント（ヘッダーの表示名を取り直す） */
export const MY_PROFILE_UPDATED_EVENT = "my-profile:updated";

/** プロフィールを編集したあとに呼ぶ */
export function invalidateMyProfile(): void {
  profileCache.invalidate();
  if (typeof window !== "undefined") window.dispatchEvent(new Event(MY_PROFILE_UPDATED_EVENT));
}

/** 子供（選手）の追加・編集・削除、保護者の紐づけ変更、チームへの参加のあとに呼ぶ */
export function invalidateMyChildren(): void {
  childrenCache.invalidate();
}
