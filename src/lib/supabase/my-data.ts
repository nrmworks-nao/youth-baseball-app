import { supabase } from "@/lib/supabase/client";
import { createAuthUserReader, type AuthClaimsUser } from "@/lib/supabase/auth-claims";
import { createSessionCache } from "@/lib/supabase/session-cache";
import type { PermissionGroup, Player, Team, TeamWithRole, User } from "@/types";

/**
 * ログイン中のユーザー自身のデータ（ユーザー ID・所属チーム・プロフィール・子供）を、画面の移動や部品の mount の
 * たびに Supabase へ問い合わせ直さず、1 回の取得結果を共有して使う（ブラウザ専用）。
 *
 * - ユーザー ID は getClaims()（JWT の署名をローカルで検証。/auth/v1/user へ問い合わせない）
 * - 所属チーム（team_members + teams）・プロフィール（users）・子供（user_children + players）は、
 *   Postgres 関数 get_my_context（20261020000003、SECURITY INVOKER）の 1 回の取得結果を session-cache.ts で共有する
 *   （アプリ起動時の 3 リクエストを 1 回に。ADR-0108）
 * - 次の操作のあとは invalidateMyProfile() / invalidateMyChildren() で捨てて取り直す（3 つまとめて取り直す）:
 *   プロフィール編集、子供（選手）の追加・編集・削除・保護者の紐づけ変更、チームへの参加
 * - 所属チームの画面での共有・取り直し（参加・退団・役割変更のあと）は current-team.ts のストア（useCurrentTeam）が
 *   getMyMemberships を使って行う
 * - ログアウト・別ユーザーでのログインで、前のユーザーの結果を全部捨てる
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

/** get_my_context の取得結果（画面で使う形） */
export interface MyContext {
  /** 在籍中の所属（useCurrentTeam の teams と同じ形） */
  memberships: TeamWithRole[];
  /** users の行（ないときは null） */
  profile: User | null;
  children: MyChildLink[];
}

/** get_my_context の戻り値（jsonb） */
interface MyContextResponse {
  user_id: string | null;
  memberships: {
    id: string;
    permission_group: PermissionGroup;
    is_admin: boolean | null;
    teams: Team | null;
  }[];
  profile: User | null;
  children: MyChildLink[];
}

/** get_my_context の戻り値から画面で使う形を作る（所属の変換は以前の fetchMemberships と同じ） */
export function toMyContext(response: MyContextResponse): MyContext {
  return {
    memberships: response.memberships.map(
      (row): TeamWithRole => ({
        team: row.teams as Team,
        permission_group: row.permission_group,
        is_admin: row.is_admin ?? false,
        member_id: row.id,
      })
    ),
    profile: response.profile,
    children: response.children,
  };
}

const contextCache = createSessionCache<MyContext>({ ttlMs: MY_DATA_TTL_MS });

let authWatching = false;
let watchedUserId: string | null | undefined;

/** ログアウト・別ユーザーでのログインで、前のユーザーのキャッシュを捨てる */
function watchAuthUser() {
  if (authWatching || typeof window === "undefined") return;
  authWatching = true;
  // コールバック内で supabase の処理を await しないこと
  supabase.auth.onAuthStateChange((_event, session) => {
    const userId = session?.user.id ?? null;
    if (watchedUserId !== undefined && watchedUserId !== userId) contextCache.invalidate();
    watchedUserId = userId;
  });
}

/**
 * 自分の所属チーム・プロフィール・子供（get_my_context）。取得済みなら問い合わせない。
 * fresh: true なら取得済みの結果を捨てて取り直す（所属チームのストアの取り直し）
 */
export function getMyContext(userId: string, options: { fresh?: boolean } = {}): Promise<MyContext> {
  watchAuthUser();
  if (options.fresh) contextCache.invalidate();
  return contextCache.get(userId, async () => {
    const { data, error } = await supabase.rpc("get_my_context");
    if (error) throw error;
    const response = data as MyContextResponse;
    // 取得中にログアウト・別ユーザーでのログインがあった結果を、前のユーザーのキーで残さない
    if (response.user_id !== userId) throw new Error("ログイン中のユーザーが変わりました");
    return toMyContext(response);
  });
}

/** 自分の在籍中の所属（useCurrentTeam のストアの中身）。取得済みなら問い合わせない */
export async function getMyMemberships(
  userId: string,
  options: { fresh?: boolean } = {}
): Promise<TeamWithRole[]> {
  return (await getMyContext(userId, options)).memberships;
}

/** 指定チームでの自分の在籍中の所属（役割・チーム管理者か）。在籍していなければ null */
export async function getMyMembershipInTeam(
  userId: string,
  teamId: string
): Promise<TeamWithRole | null> {
  const memberships = await getMyMemberships(userId);
  return memberships.find((m) => m.team?.id === teamId) ?? null;
}

/** 自分のプロフィール（users の行）。取得済みなら問い合わせない */
export async function getMyProfile(userId: string): Promise<User> {
  const { profile } = await getMyContext(userId);
  // 以前の .single() と同じく、行がなければエラー
  if (!profile) throw { code: "PGRST116", message: "user not found", details: null, hint: null };
  return profile;
}

/** 自分の子供（全チーム分）。取得済みなら問い合わせない */
export async function getMyChildLinks(userId: string): Promise<MyChildLink[]> {
  return (await getMyContext(userId)).children;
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

/** プロフィールを編集したあとに呼ぶ（所属・子供もまとめて次の取得で取り直す） */
export function invalidateMyProfile(): void {
  contextCache.invalidate();
  if (typeof window !== "undefined") window.dispatchEvent(new Event(MY_PROFILE_UPDATED_EVENT));
}

/** 子供（選手）の追加・編集・削除、保護者の紐づけ変更、チームへの参加のあとに呼ぶ（所属・プロフィールもまとめて取り直す） */
export function invalidateMyChildren(): void {
  contextCache.invalidate();
}
