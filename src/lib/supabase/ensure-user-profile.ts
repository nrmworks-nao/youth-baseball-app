import type { SupabaseClient, User } from "@supabase/supabase-js";
import { isLineDummyEmail } from "@/lib/utils/auth";

/**
 * ログイン時に public.users の行が無ければ作る（サーバーサイド専用）
 *
 * public.users の行は DB トリガーではなくログイン API が作る。メール自己登録で
 * 「Confirm email」が有効だった期間に登録した利用者は、signUp でセッションが返らず
 * 行が作られないまま止まっている（チーム参加・作成が team_members.user_id /
 * teams.created_by の外部キーで失敗する）。そのため、ログインのたびに
 * 「行が無ければ作る」を行い、既にある行は一切変更しない。
 */

/** 表示名が得られないときの既定値 */
const FALLBACK_DISPLAY_NAME = "ユーザー";

/** public.users に新しく作る行 */
export interface UserProfileSeed {
  id: string;
  display_name: string;
  email: string | null;
  phone: string | null;
}

/** user_metadata（本人が signUp 時に渡した値）から空でない文字列を取り出す */
function readMetadataString(
  metadata: Record<string, unknown> | undefined,
  key: string
): string | null {
  const value = metadata?.[key];
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

/**
 * auth ユーザーから public.users の初期値を組み立てる（純粋関数）
 *
 * - 表示名: user_metadata.display_name → メールアドレスの @ より前 → 「ユーザー」
 *   （LINE のダミーメールは利用者に見せる値ではないため、@ より前も使わない）
 * - 電話番号: user_metadata.phone（無ければ null）
 * - メールアドレス: 実メールのみ。LINE のダミーメールは null（/api/auth/line も email を保存しない）
 * - line_id は user_metadata から取らない。user_metadata は本人が updateUser で書き換えられるため、
 *   他人の LINE ID を名乗って /api/auth/line の line_id 逆引きを乗っ取れてしまう
 */
export function buildUserProfileSeed(
  user: Pick<User, "id" | "email" | "user_metadata">
): UserProfileSeed {
  const metadata: Record<string, unknown> | undefined = user.user_metadata;
  const realEmail =
    user.email && !isLineDummyEmail(user.email) ? user.email : null;
  const emailLocalPart = realEmail?.split("@")[0]?.trim() || null;

  return {
    id: user.id,
    display_name:
      readMetadataString(metadata, "display_name") ??
      emailLocalPart ??
      FALLBACK_DISPLAY_NAME,
    email: realEmail,
    phone: readMetadataString(metadata, "phone"),
  };
}

/**
 * public.users に本人の行が無ければ作る。既にあれば何もしない（表示名などを上書きしない）。
 *
 * INSERT ... ON CONFLICT (id) DO NOTHING の1文で行うため、同じ利用者のログインが
 * 同時に走っても重複・上書きは起きない。
 *
 * @param supabaseAdmin service_role クライアント（RLS を経由せずに本人の行を作る）
 * @param user access_token から検証済みの auth ユーザー（リクエストボディの値を渡さないこと）
 * @returns 失敗時はエラーメッセージ、成功（作成済み・既存）は null
 */
export async function ensureUserProfile(
  supabaseAdmin: SupabaseClient,
  user: Pick<User, "id" | "email" | "user_metadata">
): Promise<string | null> {
  const { error } = await supabaseAdmin
    .from("users")
    .upsert(buildUserProfileSeed(user), {
      onConflict: "id",
      ignoreDuplicates: true,
    });
  return error ? error.message : null;
}
