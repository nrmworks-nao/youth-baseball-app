import { supabase } from "@/lib/supabase/client";
import { invalidateMyChildren, invalidateMyProfile } from "@/lib/supabase/my-data";

export type ApiMethod = "POST" | "PUT" | "PATCH" | "DELETE";

/**
 * 認可付き内部 API 呼び出しの共通ヘルパー
 *
 * Authorization ヘッダにセッションの access_token を付与し、失敗時はサーバーの
 * error メッセージ（string のときのみ）か fallbackMessage で Error を投げる。
 * `Authorization: Bearer <access_token>` → `supabaseAdmin.auth.getUser(token)` で
 * 検証する service_role API（/api/teams/players 等）向けの共通呼び出し口。
 */
export async function callApi(
  path: string,
  method: ApiMethod,
  body: Record<string, unknown>,
  fallbackMessage: string
): Promise<unknown> {
  // アクセストークンを外部サービスへ誤送信しないよう、内部 API パスのみに制限する
  if (!path.startsWith("/api/")) {
    throw new Error("callApi は内部 API パス（/api/...）のみに使用できます");
  }
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const res = await fetch(path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(session?.access_token
        ? { Authorization: `Bearer ${session.access_token}` }
        : {}),
    },
    body: JSON.stringify(body),
  });
  const data: unknown = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      typeof data === "object" &&
      data !== null &&
      "error" in data &&
      typeof (data as { error: unknown }).error === "string"
        ? (data as { error: string }).error
        : fallbackMessage;
    throw new Error(message);
  }
  invalidateMyDataAfter(path);
  return data;
}

/**
 * 変更系 API が成功したら、共有している自分のデータ（my-data.ts）のうち影響するものを捨てる。
 * 選手・保護者の紐づけ（/api/teams/players・/api/teams/players/guardians）は自分の子供が変わりうる。
 * メンバーの表示名（/api/teams/members/display-name）は自分の名前の場合がある。
 */
function invalidateMyDataAfter(path: string): void {
  if (path.startsWith("/api/teams/players")) invalidateMyChildren();
  if (path.startsWith("/api/teams/members/display-name")) invalidateMyProfile();
}
