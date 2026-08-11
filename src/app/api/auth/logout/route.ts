import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase/server";

/**
 * ログアウトAPI
 *
 * 認証Cookie（sb-access-token / sb-refresh-token）は httpOnly で設定されているため、
 * クライアントJSの document.cookie では削除できない。本APIがサーバー側で削除する。
 *
 * あわせてサーバー側でセッションを失効させる（best-effort）。
 * クライアントの signOut が失敗しても、Cookie に有効な refresh token が
 * 残ったままになるモードを塞ぐため。失効に失敗しても Cookie 削除と
 * 200 応答は必ず行う（冪等性維持。ログアウトは常に成功させる）。
 */
export async function POST(request: NextRequest) {
  // CSRF対策: Origin ヘッダーが存在する場合は Host と一致することを検証する。
  // sameSite=lax はクロスサイトの form POST への Cookie 添付を防ぐが、本APIは
  // Cookie がなくても副作用（セッション失効・Cookie 削除）を持つため、第三者サイト
  // からの top-level form POST はそれだけで実行され、レスポンスの Set-Cookie
  // （削除）も first-party 文脈で適用されてしまう。加えて same-site だが
  // cross-origin のケース（サブドメイン侵害等）や SameSite 未対応のレガシー
  // ブラウザへの多層防御として、Origin と Host の一致を明示検証する。
  // Origin ヘッダーが無いリクエスト（同一オリジンのナビゲーション等）は許可する。
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin) {
    let originHost: string | null = null;
    try {
      originHost = new URL(origin).host;
    } catch {
      // 不正な Origin（"null" 等）はパース失敗としてミスマッチ扱い
      originHost = null;
    }
    if (!host || originHost !== host) {
      return NextResponse.json(
        { error: "不正なリクエストです" },
        { status: 403 }
      );
    }
  }

  // サーバー側セッション失効（best-effort）
  // admin.signOut は既定 scope=global で当該ユーザーの全 refresh token を失効させる。
  // 失敗（トークン期限切れ・ネットワーク断等）してもログアウト自体は続行する。
  const accessToken = request.cookies.get("sb-access-token")?.value;
  if (accessToken) {
    try {
      const supabaseAdmin = createServerClient();
      const { error } = await supabaseAdmin.auth.admin.signOut(accessToken);
      if (error) {
        console.error("サーバー側セッション失効に失敗しました:", error.message);
      }
    } catch (error) {
      console.error("サーバー側セッション失効に失敗しました:", error);
    }
  }

  const response = NextResponse.json({ success: true });

  // 設定時（/api/auth/line・/api/auth/email の setAuthCookies）と同一属性で削除する。
  // path / httpOnly / secure / sameSite が一致しないと削除が効かないブラウザがあるため。
  const cookieOptions = {
    path: "/",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    maxAge: 0,
  };

  response.cookies.set("sb-access-token", "", cookieOptions);
  response.cookies.set("sb-refresh-token", "", cookieOptions);

  return response;
}
