import { supabase } from "@/lib/supabase/client";
import type { BugReport } from "@/types";

/**
 * 報告者名の埋め込み。
 * bug_reports は reported_by / fixed_by の 2 本の FK が users を指すため、
 * 制約名（20260923000001 で明示的に命名）を指定して曖昧さ（PGRST201）を避ける。
 */
const BUG_REPORT_SELECT = "*, users:users!bug_reports_reported_by_fkey(display_name)";

/** チームのバグ報告一覧取得（新しい順。報告者名を結合） */
export async function getBugReports(teamId: string) {
  const { data, error } = await supabase
    .from("bug_reports")
    .select(BUG_REPORT_SELECT)
    .eq("team_id", teamId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as BugReport[];
}

/** バグ報告を登録する（reported_by は RLS で auth.uid() に限定される） */
export async function createBugReport(data: {
  team_id: string;
  reported_by: string;
  description: string;
}) {
  const { data: report, error } = await supabase
    .from("bug_reports")
    .insert(data)
    .select(BUG_REPORT_SELECT)
    .single();
  if (error) throw error;
  return report as BugReport;
}

/**
 * バグ報告を「修正済み」にする（チーム管理者（is_admin）のみ。RLS で制限）
 *
 * RLS で 0 行更新（権限なし・既に修正済み）の場合はエラーにする。
 */
export async function fixBugReport(id: string, fixedBy: string) {
  const { data: updated, error } = await supabase
    .from("bug_reports")
    .update({
      status: "fixed",
      fixed_by: fixedBy,
      fixed_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("status", "open")
    .select("id");
  if (error) throw error;
  if (!updated || updated.length === 0) {
    throw new Error("更新できませんでした（権限がないか、既に修正済みです）");
  }
}
