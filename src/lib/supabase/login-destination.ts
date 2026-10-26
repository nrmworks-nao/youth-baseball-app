import type { SupabaseClient } from "@supabase/supabase-js";
import {
  MEMBER_HOME_PATH,
  isMembershipStateRow,
  resolveMembershipDestination,
  type MembershipDestination,
  type MembershipStateRow,
} from "@/lib/utils/invite-membership";

/**
 * ログイン API（/api/auth/line・/api/auth/email）が返す、チーム所属に応じた遷移先を決める（サーバーサイド専用）
 *
 * 本人の team_members 行を在籍状態を問わず取得し、resolveMembershipDestination で判定する
 * （在籍中 → /home、承認待ちのみ → 承認待ち画面、どちらもなし → チーム作成）。
 *
 * 取得に失敗した場合は /home を返す。/home の (main) レイアウトのガードがクライアント側で
 * 所属状況を再取得して振り分け直すため、在籍メンバーを誤ってチーム作成へ送ることがない。
 *
 * @param supabaseAdmin service_role クライアント（RLS を経由せず本人の行を取得する）
 * @param userId 認証済みのユーザー ID（トークン検証済みの値を渡すこと）
 */
export async function getLoginDestination(
  supabaseAdmin: SupabaseClient,
  userId: string
): Promise<MembershipDestination> {
  const { data, error } = await supabaseAdmin
    .from("team_members")
    .select("is_active, left_at")
    .eq("user_id", userId);

  if (error) {
    console.error("ログイン後の遷移先判定 - team_members取得エラー:", error.message);
    return MEMBER_HOME_PATH;
  }

  return resolveMembershipDestination((data ?? []).filter(isMembershipStateRow));
}

/** users の行に埋め込んで取る、本人の team_members（在籍状態を問わず）の列 */
const EMBEDDED_MEMBERSHIPS = "team_members(is_active, left_at)";

/**
 * 埋め込みで取った team_members を、遷移先の判定に使う行だけにする（形の違う行は捨てる）
 */
export function toMembershipRows(embedded: unknown): MembershipStateRow[] {
  return Array.isArray(embedded) ? embedded.filter(isMembershipStateRow) : [];
}

/**
 * ログイン API 用に、public.users の本人の行と、その人の team_members（在籍状態を問わず）を 1 回で取る
 * （users を親にした埋め込み。team_members.user_id → users.id の外部キー）。
 *
 * 行が無いときは user が null。users の行が無ければ team_members の行も無い（外部キー）ため、
 * 呼び出し側は users の行を作った後に遷移先を問い合わせ直さなくてよい。
 *
 * @param supabaseAdmin service_role クライアント（RLS を経由せず本人の行を取得する）
 * @param column 本人を特定する列（id はトークン検証済みの値、line_id は LINE API で検証済みの値を渡すこと）
 * @param profileColumns users から取る列（比較に使う）
 */
export async function getLoginUserState<Row extends Record<string, unknown>>(
  supabaseAdmin: SupabaseClient,
  column: "id" | "line_id",
  value: string,
  profileColumns: string
): Promise<
  | { ok: true; user: (Row & { id: string }) | null; memberships: MembershipStateRow[] }
  | { ok: false; message: string }
> {
  const { data, error } = await supabaseAdmin
    .from("users")
    .select(`${profileColumns}, ${EMBEDDED_MEMBERSHIPS}`)
    .eq(column, value)
    .maybeSingle();
  if (error) return { ok: false, message: error.message };
  if (!data) return { ok: true, user: null, memberships: [] };
  const { team_members: embedded, ...user } = data as unknown as Record<string, unknown>;
  return {
    ok: true,
    user: user as Row & { id: string },
    memberships: toMembershipRows(embedded),
  };
}
