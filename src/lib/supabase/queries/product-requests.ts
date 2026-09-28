import { supabase } from "@/lib/supabase/client";
import type { ProductRequest, ProductRequestStatus } from "@/types";

/**
 * リクエスト者名の埋め込み。
 * bug_reports と同じく制約名（20260923000002 で明示的に命名）を指定して
 * 将来 users への FK が増えても曖昧さ（PGRST201）が出ないようにする。
 */
const PRODUCT_REQUEST_SELECT =
  "*, users:users!product_requests_requested_by_fkey(display_name)";

/** チームの商品追加リクエスト一覧取得（新しい順。リクエスト者名を結合） */
export async function getProductRequests(teamId: string) {
  const { data, error } = await supabase
    .from("product_requests")
    .select(PRODUCT_REQUEST_SELECT)
    .eq("team_id", teamId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as ProductRequest[];
}

/** 商品追加リクエストを登録する（requested_by は RLS で auth.uid() に限定される） */
export async function createProductRequest(data: {
  team_id: string;
  requested_by: string;
  product_name: string;
  product_url: string;
}) {
  const { data: request, error } = await supabase
    .from("product_requests")
    .insert(data)
    .select(PRODUCT_REQUEST_SELECT)
    .single();
  if (error) throw error;
  return request as ProductRequest;
}

/**
 * 商品追加リクエストのステータスを変更する（チーム管理者（is_admin）のみ。RLS で制限）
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
