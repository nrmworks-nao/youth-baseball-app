import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { claimsToUser } from "@/lib/supabase/auth-claims";
import { canManageMembersRole, canManagePlayersRole } from "@/lib/utils/roles";

/**
 * API Route 共通の認可ヘルパー
 *
 * Authorization ヘッダのトークンのみを認可根拠とし、リクエストボディの
 * userId は信用しない（なりすまし防止）。同じ認可ブロックが各 route に
 * コピーされると片方だけ修正される認可バグの温床になるため、ここに集約する。
 */

/** エラーレスポンス（保存内容・内部情報を含めない） */
export function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

/** service_role クライアント（サーバーサイド専用） */
export function createAdminClient(): SupabaseClient {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );
}

export type AuthResult =
  | { ok: true; userId: string }
  | { ok: false; response: NextResponse };

/**
 * アクセストークン（JWT）を検証してユーザー ID を返す（無効なら null）。
 *
 * getUser(token) は呼ぶたびに Supabase Auth（/auth/v1/user）へ問い合わせるため、getClaims(token) で
 * 署名と有効期限を検証する。このプロジェクトの JWT は ES256（非対称鍵）で署名されており、公開鍵（JWKS）は
 * サーバーのメモリに 10 分キャッシュされるので、通常は認証サーバーへ問い合わせない。
 * 検証の基準は RLS（PostgREST の JWT 検証）と同じ（ログアウト済みのトークンも有効期限内は通る）。
 * service_role で書き込み・削除を行う API と、パスワード・メールアドレスの変更など、セッションが今も
 * 有効なことまで確かめたい処理では fetchVerifiedUserId（getUser）を使う。
 */
export async function verifyAccessToken(
  client: SupabaseClient,
  token: string
): Promise<string | null> {
  try {
    const { data, error } = await client.auth.getClaims(token);
    if (error || !data) return null;
    return claimsToUser(data.claims)?.id ?? null;
  } catch {
    return null;
  }
}

/**
 * アクセストークンのユーザーを Supabase Auth（/auth/v1/user）に問い合わせて確かめ、ユーザー ID を返す
 * （無効なら null）。
 *
 * service_role は RLS を通らないため、service_role で書き込み・削除を行う API はこちらを使う。
 * 署名と有効期限だけでなく、ログアウト済みのセッション・削除されたユーザーのトークンも弾ける。
 */
export async function fetchVerifiedUserId(
  client: SupabaseClient,
  token: string
): Promise<string | null> {
  const {
    data: { user },
    error,
  } = await client.auth.getUser(token);
  if (error || !user) return null;
  return user.id;
}

function bearerToken(req: Request): string | null {
  return req.headers.get("authorization")?.replace("Bearer ", "") || null;
}

/**
 * Authorization ヘッダのトークンからユーザーIDを解決する（getUser で確かめる）。
 * service_role で書き込み・削除を行う API で使う。
 */
export async function resolveRequester(
  supabaseAdmin: SupabaseClient,
  req: Request
): Promise<string | null> {
  const token = bearerToken(req);
  if (!token) return null;
  return fetchVerifiedUserId(supabaseAdmin, token);
}

/**
 * Authorization ヘッダのトークンからユーザーIDを解決する（getClaims で署名と有効期限を確かめる）。
 * 読み取りだけの API で使う。書き込み・削除を行う API では resolveRequester を使うこと。
 */
export async function resolveRequesterForRead(
  supabaseAdmin: SupabaseClient,
  req: Request
): Promise<string | null> {
  const token = bearerToken(req);
  if (!token) return null;
  return verifyAccessToken(supabaseAdmin, token);
}

/**
 * リクエスタが対象チームの在籍 director またはチーム管理者（is_admin）であることを検証する
 *
 * 子供（選手）の個人情報を直接操作する API で使用する。
 * UI 側の usePermission.canManagePlayers（roles.ts の canManagePlayersRole）と
 * 条件を一致させること。
 */
export async function requireTeamAdmin(
  supabaseAdmin: SupabaseClient,
  req: Request,
  teamId: string
): Promise<AuthResult> {
  const userId = await resolveRequester(supabaseAdmin, req);
  if (!userId) return { ok: false, response: jsonError("認証が必要です", 401) };

  const { data: membership } = await supabaseAdmin
    .from("team_members")
    .select("permission_group, is_admin")
    .eq("team_id", teamId)
    .eq("user_id", userId)
    .eq("is_active", true)
    .limit(1)
    .maybeSingle();

  if (!membership) {
    return {
      ok: false,
      response: jsonError("このチームへのアクセス権限がありません", 403),
    };
  }
  if (
    !canManagePlayersRole(membership.permission_group, membership.is_admin === true)
  ) {
    return {
      ok: false,
      response: jsonError("選手を管理する権限がありません", 403),
    };
  }
  return { ok: true, userId };
}

/**
 * リクエスタが対象チームの在籍 director / president / vice_president またはチーム管理者（is_admin）であることを検証する
 *
 * メンバーの承認・拒否・退会を扱う API で使用する。仕様書の権限マトリクス
 * （メンバー招待・ロール変更 = チーム管理者 / 監督 / 会長 / 副会長）と、RLS の
 * team_members_update_admin_vp / team_members_delete_admin_vp（20260830000002 で
 * president を追加済み）に一致させる。条件は roles.ts の canManageMembersRole に
 * 集約し、usePermission.canManageMembersPage と単一ソース化する。
 */
export async function requireMemberManager(
  supabaseAdmin: SupabaseClient,
  req: Request,
  teamId: string
): Promise<AuthResult> {
  const userId = await resolveRequester(supabaseAdmin, req);
  if (!userId) return { ok: false, response: jsonError("認証が必要です", 401) };

  const { data: membership } = await supabaseAdmin
    .from("team_members")
    .select("permission_group, is_admin")
    .eq("team_id", teamId)
    .eq("user_id", userId)
    .eq("is_active", true)
    .limit(1)
    .maybeSingle();

  if (!membership) {
    return {
      ok: false,
      response: jsonError("このチームへのアクセス権限がありません", 403),
    };
  }
  if (!canManageMembersRole(membership.permission_group, membership.is_admin === true)) {
    return {
      ok: false,
      response: jsonError("メンバーを管理する権限がありません", 403),
    };
  }
  return { ok: true, userId };
}

export type InvitedTeam = { id: string; name: string; require_approval: boolean };

/**
 * 招待コードからチームを解決する（コード一致 + 有効期限の両方を検証）
 *
 * 期限チェックが消費箇所ごとにコピーされると片方だけ欠ける事故が起きるため
 * （失効済みコードで選手一覧を列挙できた不具合の再発防止）、ここに集約する。
 * 招待コードを認可根拠に使う経路は必ず本関数を通すこと。
 */
export async function findTeamByValidInviteCode(
  supabaseAdmin: SupabaseClient,
  inviteCode: string
): Promise<InvitedTeam | null> {
  const { data: team } = await supabaseAdmin
    .from("teams")
    .select("id, name, require_approval, invite_expires_at")
    .eq("invite_code", inviteCode)
    .limit(1)
    .maybeSingle();

  if (!team) return null;
  if (
    team.invite_expires_at &&
    new Date(team.invite_expires_at) < new Date()
  ) {
    return null;
  }
  return { id: team.id, name: team.name, require_approval: team.require_approval };
}

/**
 * 対象ユーザーが指定チームの在籍メンバーであることを確認する
 * （保護者紐づけのチーム跨ぎ防止に使用）
 */
export async function isActiveTeamMember(
  supabaseAdmin: SupabaseClient,
  userId: string,
  teamId: string
): Promise<boolean> {
  const { data } = await supabaseAdmin
    .from("team_members")
    .select("id")
    .eq("team_id", teamId)
    .eq("user_id", userId)
    .eq("is_active", true)
    .limit(1)
    .maybeSingle();
  return !!data;
}
