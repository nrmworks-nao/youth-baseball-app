-- invoice_items に DELETE ポリシーを追加（請求編集時の明細重複を防止）
--
-- 背景:
--   請求編集（src/lib/supabase/queries/accounting.ts の updateInvoice）は、既存の明細を
--   invoice_items から delete してから新しい明細を insert し直す。
--   invoice_items には SELECT / INSERT ポリシーしかなく DELETE ポリシーが無かったため、
--   RLS により delete が 0 行（エラーにはならない）となり、insert だけが成功して
--   編集のたびに明細が重複して増えていた。
--
-- 方針:
--   - ロール条件は invoice_items_insert（20260403000001）と同じ
--       permission_group IN ('director', 'treasurer') OR is_admin = true（team_id 一致）
--     に揃える。
--   - 最近のマイグレーションの流儀に合わせ、在籍中（is_active = true）の条件と TO authenticated を付ける。
--   - DELETE ... RETURNING（updateInvoice の削除件数確認）で削除行を返せるよう、同じロールが
--     invoice_items_select_admin_treasurer（SELECT）で明細を閲覧できることを前提とする。
--   - UPDATE ポリシーは追加しない（明細の編集は delete → insert で行うため不要）。
--
-- 適用手順（本番）: Supabase SQL Editor または Management API で本ファイルをそのまま実行する（冪等）。

BEGIN;

DROP POLICY IF EXISTS "invoice_items_delete" ON invoice_items;
CREATE POLICY "invoice_items_delete" ON invoice_items
  FOR DELETE TO authenticated
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'treasurer') OR is_admin = true)
    )
  );

COMMIT;
