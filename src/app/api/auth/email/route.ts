import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import {
  getLoginDestination,
  getLoginUserState,
} from "@/lib/supabase/login-destination";
import {
  resolveMembershipDestination,
  type MembershipDestination,
} from "@/lib/utils/invite-membership";
import { ensureUserProfile } from "@/lib/supabase/ensure-user-profile";

/** リクエストボディ（ユーザーの識別には使わない。本人は access_token から特定する） */
interface EmailAuthRequestBody {
  access_token: string | null;
  refresh_token: string | null;
  isSignUp: boolean;
}

function parseRequestBody(body: unknown): EmailAuthRequestBody {
  if (typeof body !== "object" || body === null) {
    return { access_token: null, refresh_token: null, isSignUp: false };
  }
  const record = body as Record<string, unknown>;
  return {
    access_token:
      typeof record.access_token === "string" ? record.access_token : null,
    refresh_token:
      typeof record.refresh_token === "string" ? record.refresh_token : null,
    isSignUp: record.isSignUp === true,
  };
}

/**
 * メール認証後のCookie設定・遷移先判定API
 *
 * クライアント側でsignInWithPassword/signUp後（およびログイン画面の既存セッション復帰時）に呼ばれ、
 * public.users の行が無ければ作り、セッションCookieを設定し、チーム所属に応じた遷移先を返す
 * （users の行と team_members は 1 回で取り、行があれば users には書き込まない）
 */
export async function POST(req: Request) {
  try {
    const { access_token, refresh_token, isSignUp } = parseRequestBody(
      await req.json()
    );

    if (!access_token || !refresh_token) {
      return NextResponse.json(
        { error: "セッション情報が不足しています" },
        { status: 400 }
      );
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // access_tokenからユーザー情報を取得
    const { data: { user }, error: userError } = await supabaseAdmin.auth.getUser(access_token);

    if (userError || !user) {
      return NextResponse.json(
        { error: "ユーザー情報の取得に失敗しました" },
        { status: 401 }
      );
    }

    // public.users の本人の行と team_members（遷移先の判定用）を 1 回で取る。
    // 行があれば書き込まない（既存の行は変更しない）。取得に失敗したときは今までどおり
    // 「行が無ければ作る」を書き込みで行い、遷移先は team_members を問い合わせて決める
    const state = await getLoginUserState(supabaseAdmin, "id", user.id, "id");
    if (!state.ok) {
      console.error("usersテーブル取得エラー:", state.message);
    }
    // 取得できた所属から決めた遷移先（取得に失敗したときは null）
    let knownDestination: MembershipDestination | null = null;

    // public.users の行が無ければ作る（新規登録・ログインの区別なく。既存の行は変更しない）。
    // 「Confirm email」が有効だった期間の登録者は signUp でセッションが返らず行が無いまま
    // ログインしてくるため、ここで作らないとチーム参加・作成が外部キーで失敗する。
    // 作れないまま進めても同じ外部キーで後から失敗するだけなので、ログインを失敗として返す
    // （LINE ログインの利用者が既存セッションでここを通っても、既存の行は上書きされない）
    if (!state.ok || !state.user) {
      const profileError = await ensureUserProfile(supabaseAdmin, user);
      if (profileError) {
        console.error("usersテーブル作成エラー:", profileError);
        return NextResponse.json(
          { error: "ユーザー情報の登録に失敗しました。再度お試しください。" },
          { status: 500 }
        );
      }
    }
    if (state.ok) {
      // users の行が無かった人は team_members の行も無い（外部キー）ため、空の所属で決める
      knownDestination = resolveMembershipDestination(state.memberships);
    }

    if (isSignUp) {
      // メール自己登録ユーザーは signUp 時に本人がパスワードを設定しているため、
      // password_set_at を app_metadata に刻印する（クライアントの signUp では
      // app_metadata を書けないため、サーバーサイドの本APIで admin API により刻印。
      // app_metadata は本人が改ざんできず、update-credentials の currentPassword
      // 要求判定とマイページの表示判定 = hasOwnPassword() の根拠になる）。
      // 刻印に失敗しても hasOwnPassword() の推論（実メール + email_set_at なし）で
      // 同じ判定になるため、ログのみ残して続行する
      if (!user.app_metadata?.password_set_at) {
        const { error: stampError } =
          await supabaseAdmin.auth.admin.updateUserById(user.id, {
            app_metadata: {
              ...(user.app_metadata ?? {}),
              password_set_at: new Date().toISOString(),
            },
          });
        if (stampError) {
          console.error("password_set_at 刻印エラー:", stampError.message);
        }
      }
    }

    // チーム所属（在籍中・承認待ち・なし）に応じた遷移先
    const redirectTo =
      knownDestination ?? (await getLoginDestination(supabaseAdmin, user.id));

    const response = NextResponse.json({
      userId: user.id,
      redirectTo,
    });

    // 認証Cookie設定
    const cookieOptions = {
      path: "/",
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax" as const,
      maxAge: 60 * 60 * 24 * 7, // 7日間
    };

    response.cookies.set("sb-access-token", access_token, cookieOptions);
    response.cookies.set("sb-refresh-token", refresh_token, cookieOptions);

    return response;
  } catch (err) {
    console.error("メール認証APIエラー:", err);
    return NextResponse.json(
      { error: "認証処理中にエラーが発生しました" },
      { status: 500 }
    );
  }
}
