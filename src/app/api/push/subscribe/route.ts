import { NextResponse } from "next/server";
import {
  createAdminClient,
  isActiveTeamMember,
  jsonError,
  resolveRequester,
} from "@/lib/supabase/api-auth";

/** endpoint（push サービスの URL）と鍵の長さ上限（異常な値の保存防止） */
const ENDPOINT_MAX_LENGTH = 2048;
const KEY_MAX_LENGTH = 512;

/** endpoint は https の URL のみ受け付ける */
function isValidEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > ENDPOINT_MAX_LENGTH) {
    return false;
  }
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function isValidKey(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= KEY_MAX_LENGTH;
}

/**
 * Web Push 購読の登録 API
 *
 * body: { endpoint, keys: { p256dh, auth }, teamId }
 * push_subscriptions に endpoint をキーに upsert する（同じ端末の再登録・チーム切替は
 * user_id / team_id / 鍵の更新になる）。
 *
 * 認可: Authorization ヘッダのトークンのユーザーが teamId の在籍メンバーであること
 *       （他チームの購読として登録し、そのチームの通知を受け取ることを防ぐ）。
 * 認証チェックは入力検証より前に行う（未認証に入力エラーの有無を返さない）。
 */
export async function POST(req: Request) {
  try {
    const supabaseAdmin = createAdminClient();
    const body = await req.json().catch(() => ({}));
    const { endpoint, keys, teamId } = body as {
      endpoint?: unknown;
      keys?: { p256dh?: unknown; auth?: unknown } | null;
      teamId?: unknown;
    };

    if (typeof teamId !== "string" || !teamId) {
      return jsonError("チームIDが必要です", 400);
    }

    const userId = await resolveRequester(supabaseAdmin, req);
    if (!userId) return jsonError("認証が必要です", 401);
    if (!(await isActiveTeamMember(supabaseAdmin, userId, teamId))) {
      return jsonError("このチームへのアクセス権限がありません", 403);
    }

    if (!isValidEndpoint(endpoint)) {
      return jsonError("購読情報の形式が正しくありません", 400);
    }
    const p256dh = keys?.p256dh;
    const auth = keys?.auth;
    if (!isValidKey(p256dh) || !isValidKey(auth)) {
      return jsonError("購読情報の形式が正しくありません", 400);
    }

    const { error } = await supabaseAdmin.from("push_subscriptions").upsert(
      {
        user_id: userId,
        team_id: teamId,
        endpoint,
        keys_p256dh: p256dh,
        keys_auth: auth,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "endpoint" }
    );
    if (error) {
      console.error("プッシュ購読登録エラー:", error);
      return jsonError("処理に失敗しました", 500);
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("プッシュ購読登録APIエラー:", err);
    return jsonError("処理に失敗しました", 500);
  }
}
