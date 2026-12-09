import {
  createClient,
  type Session,
  type SupabaseClient,
} from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import crypto from "crypto";
import { buildLineDummyEmail } from "@/lib/utils/auth";
import {
  getLoginDestination,
  getLoginUserState,
} from "@/lib/supabase/login-destination";
import {
  resolveMembershipDestination,
  type MembershipStateRow,
} from "@/lib/utils/invite-membership";
import {
  LINE_USER_ROW_COLUMNS,
  buildLineUserRow,
  isLineUserRowUpToDate,
} from "@/lib/utils/line-user-row";

/**
 * LINE認証後のSupabase Auth連携API
 *
 * 受け付ける認証データ（優先順位順）：
 * 1. accessToken: LIFFアクセストークン → LINE APIで検証してプロフィール取得（推奨）
 * 2. idToken: LIFF IDトークン → LINE APIで検証
 *
 * lineUserId の直接送信（旧・方式3）は受理しない：
 * LINE userId は公開され得る「識別子」であり、本人性を証明する「資格情報」では
 * ないため、無検証で受理すると任意の userId を指定したアカウント乗っ取りが
 * 可能になる。認証には必ず LINE API で検証可能なトークンを要求する。
 *
 * 処理フロー：
 * - usersテーブルを line_id で逆引きして既存ユーザーを特定
 * - 未登録なら Supabase Auth ユーザーを作成
 * - generateLink(magiclink) + verifyOtp でセッション確立（メール送信なし・SMTP不要）
 * - usersテーブルにUPSERT（登録済みで内容が同じなら書き込まない）
 * - team_membersの所属チェック（在籍中 → /home、承認待ちのみ → /pending、なし → /onboarding）
 * - セッションCookieを設定
 *
 * セッション確立に signInWithPassword を使わない理由：
 * ユーザーが /api/auth/update-credentials で実メール・パスワードを設定すると
 * ダミーメール + 決定的パスワードによるサインインは成立しなくなるため、
 * メール送信を伴わない magiclink 検証方式に統一している（レガシーの
 * 決定的パスワードによる signInWithPassword フォールバックは撤去済み）。
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { accessToken, idToken } = body;

    // LINE プロフィール情報を取得（認証方式に応じて）
    let lineProfile: {
      userId: string;
      displayName: string;
      pictureUrl?: string;
    };

    if (accessToken) {
      // 方式1: LIFFアクセストークンでLINE APIからプロフィール取得（最も安全）
      const profileRes = await fetch("https://api.line.me/v2/profile", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      if (!profileRes.ok) {
        const errorText = await profileRes.text();
        console.error("LINEプロフィール取得失敗:", profileRes.status, errorText);
        return NextResponse.json(
          { error: "LINEアクセストークンの検証に失敗しました" },
          { status: 401 }
        );
      }

      const profileData = await profileRes.json();
      lineProfile = {
        userId: profileData.userId,
        displayName: profileData.displayName,
        pictureUrl: profileData.pictureUrl,
      };
    } else if (idToken) {
      // 方式2: IDトークンを検証
      const channelId = process.env.LINE_LOGIN_CHANNEL_ID || "";
      if (!channelId) {
        console.error("LINE_LOGIN_CHANNEL_ID が設定されていません");
        return NextResponse.json(
          { error: "サーバー設定エラー: LINE_LOGIN_CHANNEL_ID未設定" },
          { status: 500 }
        );
      }

      const verifyRes = await fetch(
        "https://api.line.me/oauth2/v2.1/verify",
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            id_token: idToken,
            client_id: channelId,
          }),
        }
      );

      if (!verifyRes.ok) {
        const errorText = await verifyRes.text();
        console.error("IDトークン検証失敗:", verifyRes.status, errorText);
        return NextResponse.json(
          { error: "LINE IDトークンの検証に失敗しました" },
          { status: 401 }
        );
      }

      const tokenData = await verifyRes.json();
      lineProfile = {
        userId: tokenData.sub,
        displayName: tokenData.name,
        pictureUrl: tokenData.picture,
      };
    } else {
      // accessToken / idToken のいずれも無い場合は認証不可。
      // lineUserId 直送のフォールバックは、無検証の識別子だけでセッションを
      // 発行してしまう（＝任意アカウント乗っ取り）ため受理しない。
      return NextResponse.json(
        { error: "認証情報が必要です" },
        { status: 400 }
      );
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

    // Admin client (service role) でユーザー管理
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // 1. usersテーブルを line_id で逆引きして既存ユーザーを特定
    //    （実メール設定済みのユーザーはダミーメールでは特定できないため）。
    //    書き込みが必要かの判定に使う列と、遷移先の判定に使う team_members も同じ 1 回で取る
    const lookup = await getLoginUserState(
      supabaseAdmin,
      "line_id",
      lineProfile.userId,
      LINE_USER_ROW_COLUMNS
    );

    if (!lookup.ok) {
      console.error("LINE認証 - ユーザー逆引きエラー:", lookup.message);
      return NextResponse.json(
        { error: "認証処理に失敗しました" },
        { status: 500 }
      );
    }
    const existingUser = lookup.user;

    // 2. セッション確立に使う auth メールを決定
    let authEmail: string;

    if (existingUser) {
      // 既存ユーザー: auth 側の現在のメールを取得
      // （update-credentials で実メールに変更済みでも正しく動くようにする）
      const { data: authUserData, error: getUserError } =
        await supabaseAdmin.auth.admin.getUserById(existingUser.id);

      if (getUserError || !authUserData?.user?.email) {
        console.error(
          "LINE認証 - authユーザー取得エラー:",
          getUserError?.message
        );
        return NextResponse.json(
          { error: "認証処理に失敗しました" },
          { status: 500 }
        );
      }
      authEmail = authUserData.user.email;
    } else {
      // 新規ユーザー: ダミーメール + 決定的パスワードで作成
      // （パスワードはセッション確立には使用しないが、空にしないための初期値）
      const dummyEmail = buildLineDummyEmail(lineProfile.userId);

      // 初期パスワードの鍵（LINE_CHANNEL_SECRET）が未設定なら、ユーザーを作らずに止める（fail closed）。
      // 以前は未設定のとき固定文字列にフォールバックしていたため、鍵がリポジトリに載っている値になり、
      // LINE ユーザー ID を知る人がダミーメールと初期パスワードを再現してメール + パスワードで
      // ログインできた（Issue #130、ADR-0124）。設定漏れに気づけるよう、代わりの値では続行しない。
      // 既存ユーザーのログイン（上の分岐）はこの鍵を使わないため、未設定でも影響しない
      // 空文字・空白だけの値も未設定として扱う
      const secret = process.env.LINE_CHANNEL_SECRET;
      if (!secret || secret.trim() === "") {
        console.error(
          "LINE認証 - LINE_CHANNEL_SECRET が設定されていないため、新規ユーザーを作成しません"
        );
        return NextResponse.json(
          { error: "サーバー設定エラー: LINE_CHANNEL_SECRET未設定" },
          { status: 500 }
        );
      }
      const initialPassword = crypto
        .createHmac("sha256", secret)
        .update(lineProfile.userId)
        .digest("hex");

      const { error: createError } = await supabaseAdmin.auth.admin.createUser({
        email: dummyEmail,
        password: initialPassword,
        email_confirm: true,
        user_metadata: {
          line_id: lineProfile.userId,
          display_name: lineProfile.displayName,
          picture_url: lineProfile.pictureUrl,
        },
      });

      if (createError) {
        const isAlreadyRegistered =
          createError.message.includes("already") ||
          createError.message.includes("exists") ||
          createError.status === 422;

        if (!isAlreadyRegistered) {
          console.error("LINE認証 - ユーザー作成エラー:", createError);
          return NextResponse.json(
            { error: "ユーザー登録に失敗しました" },
            { status: 500 }
          );
        }
        // auth ユーザーは存在するが users 行が無いケース（過去のUPSERT失敗等）。
        // この場合 auth メールはダミーメールのままなのでそのまま使用する
      }

      authEmail = dummyEmail;
    }

    // 3. generateLink + verifyOtp でセッション確立（メール送信なし）
    const session = await createSessionForEmail(
      supabaseAdmin,
      supabaseUrl,
      supabaseAnonKey,
      authEmail
    );

    if (!session) {
      return NextResponse.json(
        { error: "認証処理に失敗しました" },
        { status: 500 }
      );
    }

    const authUserId = session.user.id;

    const redirectTo = await determineRedirect(
      supabaseAdmin,
      authUserId,
      lineProfile.userId,
      lineProfile.displayName,
      lineProfile.pictureUrl,
      existingUser,
      lookup.memberships
    );

    const response = NextResponse.json({
      session: {
        access_token: session.access_token,
        refresh_token: session.refresh_token,
        // クライアントが setSession を完了できなかった場合に、通信なしで
        // supabase-js の保存形式のセッションを組み立てるために返す（liff.ts の persistSessionToStorage）
        user: session.user,
      },
      userId: authUserId,
      redirectTo,
    });

    setAuthCookies(response, session);
    return response;
  } catch (err) {
    console.error("LINE認証APIエラー:", err);
    return NextResponse.json(
      { error: "内部エラーが発生しました" },
      { status: 500 }
    );
  }
}

/**
 * generateLink(magiclink) + verifyOtp でセッションを確立する
 *
 * - admin.generateLink はリンクを生成するだけでメールを送信しない（SMTP不要）
 * - 返却された hashed_token を anon クライアントの verifyOtp に渡してセッション取得
 * - supabase-js 2.101 の EmailOtpType は "magiclink" / "email" の両方を許容するが、
 *   token_hash 検証には GoTrue 側で magiclink / signup 両トークンを検証できる
 *   "email" を使用する（サーバーサイド検証の推奨タイプ）
 */
async function createSessionForEmail(
  supabaseAdmin: SupabaseClient,
  supabaseUrl: string,
  supabaseAnonKey: string,
  email: string
): Promise<Session | null> {
  const { data: linkData, error: linkError } =
    await supabaseAdmin.auth.admin.generateLink({
      type: "magiclink",
      email,
    });

  if (linkError || !linkData?.properties?.hashed_token) {
    console.error("LINE認証 - magiclink生成エラー:", linkError?.message);
    return null;
  }

  const anonClient = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: verifyData, error: verifyError } =
    await anonClient.auth.verifyOtp({
      token_hash: linkData.properties.hashed_token,
      type: "email",
    });

  if (verifyError || !verifyData?.session) {
    console.error("LINE認証 - OTP検証エラー:", verifyError?.message);
    return null;
  }

  return verifyData.session;
}

/**
 * usersテーブルにUPSERTし、遷移先を決定する
 *
 * line_id の逆引き（getLoginUserState）で取った本人の行が、書き込む内容と同じなら UPSERT しない
 * （ログインのたびに同じ内容を書き込まない）。初回ログイン・LINE の名前や写真が変わったとき・
 * アプリで変えた表示名を戻すときは今までどおり UPSERT する。
 * 遷移先は、逆引きで取った行が本人の行なら同じ 1 回で取った team_members で決め、
 * そうでなければ（初回ログインなど）team_members を問い合わせる。
 */
async function determineRedirect(
  supabaseAdmin: SupabaseClient,
  authUserId: string,
  lineUserId: string,
  displayName: string,
  pictureUrl: string | undefined,
  existingUser: Record<string, unknown> | null,
  existingMemberships: MembershipStateRow[]
): Promise<string> {
  const row = buildLineUserRow(authUserId, lineUserId, displayName, pictureUrl);

  if (!isLineUserRowUpToDate(existingUser, row)) {
    const { error: upsertError } = await supabaseAdmin
      .from("users")
      .upsert(row, { onConflict: "id" });

    if (upsertError) {
      console.error("usersテーブルUPSERTエラー:", upsertError.message);
      // エラーでも続行（遷移先判定は行う）
    }
  }

  // チーム所属（在籍中・承認待ち・なし）に応じた遷移先
  if (existingUser?.id === authUserId) {
    return resolveMembershipDestination(existingMemberships);
  }
  return getLoginDestination(supabaseAdmin, authUserId);
}

/**
 * レスポンスに認証Cookieを設定
 */
function setAuthCookies(
  response: NextResponse,
  session: { access_token: string; refresh_token: string }
) {
  const cookieOptions = {
    path: "/",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    maxAge: 60 * 60 * 24 * 7, // 7日間
  };

  response.cookies.set("sb-access-token", session.access_token, cookieOptions);
  response.cookies.set(
    "sb-refresh-token",
    session.refresh_token,
    cookieOptions
  );
}
