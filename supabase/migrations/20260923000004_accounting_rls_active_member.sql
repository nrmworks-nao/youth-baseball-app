-- 請求まわり（invoices / invoice_items / payments）の会計担当向けポリシーに在籍条件を追加
--
-- 背景:
--   invoices / invoice_items / payments の会計担当向けポリシー（20260403000001 で定義）は、
--   team_members のサブクエリに在籍条件（is_active = true）を持っていなかった。
--   そのため is_active = false の team_members 行（退団済み・承認待ち）しか持たないユーザーでも、
--   その行の permission_group が director / treasurer、または is_admin = true であれば、
--   チームの請求・明細・入金の閲覧・作成・更新ができてしまう（例: 会計担当のまま退団した保護者）。
--   20260923000003 の invoice_items_delete は既に在籍条件付きのため、請求まわりの条件を揃える。
--
-- 方針:
--   - ロール条件は一切変えない（permission_group IN ('director', 'treasurer') OR is_admin = true、team_id 一致）。
--     team_members サブクエリに AND is_active = true を足すだけにする。
--   - 本番の現状定義（pg_policies で確認済み）は 20260403000001 の定義と一致している。
--   - 20260923000003 に合わせて TO authenticated を付ける（現状はすべて roles = {public}）。
--     anon は auth.uid() が NULL でサブクエリがどの行にも一致しないため、元々どのポリシーも通らず
--     実質的な挙動の変化はない。
--   - UPDATE ポリシー（invoices_update / payments_update）は現状どおり WITH CHECK を付けない
--     （USING がそのまま更新後の行のチェックにも使われる現状の挙動を維持する）。
--   - 対象外（変更しない）:
--       保護者本人向けの invoices_select_own / invoice_items_select_own / payments_select_own、
--       invoice_items_delete（20260923000003 で在籍条件付き）、ledger_entries などほかのテーブル。
--
-- 適用手順（本番）: Supabase SQL Editor または Management API で本ファイルをそのまま実行する（冪等）。
--   20260923000003 の後に適用すること。

BEGIN;

-- ============================================================
-- invoices
-- ============================================================
DROP POLICY IF EXISTS "invoices_select_admin_treasurer" ON invoices;
CREATE POLICY "invoices_select_admin_treasurer" ON invoices
  FOR SELECT TO authenticated
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'treasurer') OR is_admin = true)
    )
  );

DROP POLICY IF EXISTS "invoices_insert" ON invoices;
CREATE POLICY "invoices_insert" ON invoices
  FOR INSERT TO authenticated
  WITH CHECK (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'treasurer') OR is_admin = true)
    )
  );

DROP POLICY IF EXISTS "invoices_update" ON invoices;
CREATE POLICY "invoices_update" ON invoices
  FOR UPDATE TO authenticated
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'treasurer') OR is_admin = true)
    )
  );

-- ============================================================
-- invoice_items
-- ============================================================
DROP POLICY IF EXISTS "invoice_items_select_admin_treasurer" ON invoice_items;
CREATE POLICY "invoice_items_select_admin_treasurer" ON invoice_items
  FOR SELECT TO authenticated
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'treasurer') OR is_admin = true)
    )
  );

DROP POLICY IF EXISTS "invoice_items_insert" ON invoice_items;
CREATE POLICY "invoice_items_insert" ON invoice_items
  FOR INSERT TO authenticated
  WITH CHECK (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'treasurer') OR is_admin = true)
    )
  );

-- ============================================================
-- payments
-- ============================================================
DROP POLICY IF EXISTS "payments_select_admin_treasurer" ON payments;
CREATE POLICY "payments_select_admin_treasurer" ON payments
  FOR SELECT TO authenticated
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'treasurer') OR is_admin = true)
    )
  );

DROP POLICY IF EXISTS "payments_insert" ON payments;
CREATE POLICY "payments_insert" ON payments
  FOR INSERT TO authenticated
  WITH CHECK (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'treasurer') OR is_admin = true)
    )
  );

DROP POLICY IF EXISTS "payments_update" ON payments;
CREATE POLICY "payments_update" ON payments
  FOR UPDATE TO authenticated
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'treasurer') OR is_admin = true)
    )
  );

COMMIT;
