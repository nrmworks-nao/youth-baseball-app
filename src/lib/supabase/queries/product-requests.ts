import { supabase } from "@/lib/supabase/client";
import type { ProductRequest, ProductRequestStatus } from "@/types";

const PRODUCT_REQUEST_STATUSES: readonly ProductRequestStatus[] = ["pending", "approved", "rejected"];

function isProductRequestStatus(value: unknown): value is ProductRequestStatus {
  return typeof value === "string" && (PRODUCT_REQUEST_STATUSES as readonly string[]).includes(value);
}

function isStringOrNull(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

/**
 * get_product_requests_for_site_admin() の 1 行が ProductRequest の形かを確かめる型ガード
 * （team_name / requester_name は LEFT JOIN のため null があり得る）
 */
function isProductRequest(value: unknown): value is ProductRequest {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.id === "string" &&
    typeof row.team_id === "string" &&
    isStringOrNull(row.team_name) &&
    typeof row.requested_by === "string" &&
    isStringOrNull(row.requester_name) &&
    typeof row.product_name === "string" &&
    typeof row.product_url === "string" &&
    isProductRequestStatus(row.status) &&
    typeof row.created_at === "string"
  );
}

/**
 * 全チームの商品追加リクエスト一覧取得（サイト管理者のみ。新しい順。チーム名・リクエスト者名付き）
 *
 * users / teams の RLS はサイト管理者向けに広げていないため、埋め込みではなく
 * SECURITY DEFINER の get_product_requests_for_site_admin() で必要な列だけを受け取る。
 * サイト管理者以外が呼ぶと 42501 のエラーになる。
 */
export async function getProductRequestsForSiteAdmin(): Promise<ProductRequest[]> {
  const { data, error } = await supabase.rpc("get_product_requests_for_site_admin");
  if (error) throw error;
  const rows: unknown = data;
  if (rows === null) return [];
  if (!Array.isArray(rows) || !rows.every(isProductRequest)) {
    throw new Error("リクエスト一覧の形式が正しくありません");
  }
  return rows;
}

/**
 * 商品追加リクエストを登録する（requested_by は RLS で auth.uid() に限定される）
 *
 * 登録結果は画面で使わないため RETURNING（.select()）は付けない。
 */
export async function createProductRequest(data: {
  team_id: string;
  requested_by: string;
  product_name: string;
  product_url: string;
}): Promise<void> {
  const { error } = await supabase.from("product_requests").insert(data);
  if (error) throw error;
}

/**
 * 商品追加リクエストのステータスを変更する（サイト管理者のみ。RLS と列権限で制限。書き換えられるのは status 列だけ）
 *
 * 未対応（pending）の行だけを対象にし、RLS で 0 行更新（権限なし・対応済み）の場合はエラーにする。
 */
export async function updateProductRequestStatus(
  id: string,
  status: Exclude<ProductRequestStatus, "pending">
) {
  const { data: updated, error } = await supabase
    .from("product_requests")
    .update({ status })
    .eq("id", id)
    .eq("status", "pending")
    .select("id");
  if (error) throw error;
  if (!updated || updated.length === 0) {
    throw new Error("更新できませんでした（権限がないか、既に対応済みです）");
  }
}
