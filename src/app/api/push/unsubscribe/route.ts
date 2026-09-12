import { NextResponse } from "next/server";
import { createAdminClient, jsonError, resolveRequester } from "@/lib/supabase/api-auth";

/**
 * Web Push 購読の解除 API
 *
 * body: { endpoint }
 * 本人（Authorization ヘッダのトークンのユーザー）の購読のみ削除する。
 * 該当行がなくても成功を返す（ブラウザ側で先に解除されている場合があるため）。
 */
export async function POST(req: Request) {
  try {
    const supabaseAdmin = createAdminClient();
    const body = await req.json().catch(() => ({}));
    const { endpoint } = body as { endpoint?: unknown };

    const userId = await resolveRequester(supabaseAdmin, req);
    if (!userId) return jsonError("認証が必要です", 401);

    if (typeof endpoint !== "string" || !endpoint) {
      return jsonError("購読情報が必要です", 400);
    }

    const { error } = await supabaseAdmin
      .from("push_subscriptions")
      .delete()
      .eq("endpoint", endpoint)
      .eq("user_id", userId);
    if (error) {
      console.error("プッシュ購読解除エラー:", error);
      return jsonError("処理に失敗しました", 500);
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("プッシュ購読解除APIエラー:", err);
    return jsonError("処理に失敗しました", 500);
  }
}
