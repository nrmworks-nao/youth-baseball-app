import { NextResponse } from "next/server";

/**
 * ログアウトAPI
 *
 * 認証Cookie（sb-access-token / sb-refresh-token）は httpOnly で設定されているため、
 * クライアントJSの document.cookie では削除できない。本APIがサーバー側で削除する。
 *
 * Cookieを消すだけの冪等操作のため、トークン検証は行わない
 * （ログアウトは常に成功させる）。
 */
export async function POST() {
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
