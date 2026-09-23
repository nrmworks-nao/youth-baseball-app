-- 会計まわり（fee_settings / invoices / invoice_items / payments / ledger_entries）の管理用ポリシーのロールを
-- 「サイト管理者・監督・会長・副会長・会計」の5ロールに統一する
--
-- 背景:
--   会計を操作できるロールが、仕様書 2.2 の権限マトリクス（会費設定・請求作成 = サイト管理者 / 会長 / 副会長 / 会計）、
--   仕様書 5.1（会計・会長・監督のみ書き込み可）、画面（編集・キャンセルボタンは president / vice_president / treasurer、
--   請求作成・会費設定・入金記録ページは director / treasurer）、RLS（director / treasurer / is_admin）で一致しておらず、
--   会長・副会長はボタンが出るのに保存が RLS で失敗し、監督は RLS 上は操作できるのにボタンが出なかった。
--   ユーザーの決定により、会費設定・請求の作成・編集・キャンセル・入金記録・収支台帳を
--   サイト管理者（is_admin）・監督（director）・会長（president）・副会長（vice_president）・会計（treasurer）の
--   5ロールに統一する（入金記録は ledger_entries に自動計上するため、収支台帳も同じ5ロールに揃える）。
--
-- 方針:
--   - 対象の14本を DROP POLICY IF EXISTS → CREATE POLICY で作り直し、条件をすべて次に揃える。
--       team_id IN (SELECT team_id FROM team_members
--                   WHERE user_id = auth.uid() AND is_active = true
--                     AND (permission_group IN ('director', 'president', 'vice_president', 'treasurer') OR is_admin = true))
--     ロール一覧はアプリ側の src/lib/utils/roles.ts の ACCOUNTING_MANAGER_GROUPS（usePermission.canManageFees /
--     canRecordPayments の判定に使う）と一致させること。
--   - invoices / invoice_items / payments の9本（20260923000003 / 20260923000004 で在籍条件と TO authenticated 済み）は
--     ロール条件だけが変わる。
--   - fee_settings の2本（fee_settings_insert / fee_settings_update）と ledger_entries の3本
--     （ledger_entries_select_admin_treasurer / ledger_entries_insert / ledger_entries_update）は、変更前は
--     在籍条件なし・roles = {public} だった。ほかの会計テーブルに揃えて、在籍条件（is_active = true）と
--     TO authenticated も新たに付ける。anon は auth.uid() が NULL でサブクエリがどの行にも一致しないため、
--     TO authenticated による実質的な挙動の変化はない。
--     ※ fee_settings にも is_active 列（会費設定の有効・無効）があるが、サブクエリ内の is_active は
--       FROM 句の team_members の列に解決される（在籍条件であり、会費設定の有効・無効ではない）。
--   - UPDATE（invoices_update / payments_update / fee_settings_update / ledger_entries_update）は従来どおり
--     WITH CHECK を付けない（USING が更新後の行のチェックにも使われる現状の挙動を維持する）。
--   - ポリシー名は変えない。*_select_admin_treasurer は名前と中身（5ロール）がずれるが、20260330100001 などの
--     過去の冪等ファイルが同じ名前で DROP / CREATE しているため、改名するとそれらを再実行したときに
--     旧名のポリシー（旧ロール条件）が新名のポリシーと並存し、permissive の OR 合成で権限が広がってしまう。
--   - update_invoice_with_items（20260923000005）は SECURITY INVOKER で呼び出したユーザーの RLS がそのまま効くため、
--     関数の変更は不要（本ファイルの適用で会長・副会長も請求を編集できるようになる）。
--
-- 対象外（変更しない）:
--   - fee_settings_select_team（チームメンバー全員向けの SELECT。管理者向けではない。在籍条件はなく、退団済み・承認待ちの行でも一致する＝既存の課題）
--   - 保護者本人向けの invoices_select_own / invoice_items_select_own / payments_select_own
--   - invoices / payments / fee_settings / ledger_entries の DELETE ポリシーは存在せず、新設しない
--     （invoice_items_delete は本ファイルで5ロールに揃える）
--
-- 適用手順（本番）: Supabase SQL Editor または Management API で本ファイルをそのまま実行する（冪等）。
--   20260923000005 の後に適用すること。

BEGIN;

-- ============================================================
-- fee_settings（在籍条件と TO authenticated を新たに付ける）
-- ============================================================
DROP POLICY IF EXISTS "fee_settings_insert" ON fee_settings;
CREATE POLICY "fee_settings_insert" ON fee_settings
  FOR INSERT TO authenticated
  WITH CHECK (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'president', 'vice_president', 'treasurer') OR is_admin = true)
    )
  );

DROP POLICY IF EXISTS "fee_settings_update" ON fee_settings;
CREATE POLICY "fee_settings_update" ON fee_settings
  FOR UPDATE TO authenticated
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'president', 'vice_president', 'treasurer') OR is_admin = true)
    )
  );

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
        AND (permission_group IN ('director', 'president', 'vice_president', 'treasurer') OR is_admin = true)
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
        AND (permission_group IN ('director', 'president', 'vice_president', 'treasurer') OR is_admin = true)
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
        AND (permission_group IN ('director', 'president', 'vice_president', 'treasurer') OR is_admin = true)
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
        AND (permission_group IN ('director', 'president', 'vice_president', 'treasurer') OR is_admin = true)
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
        AND (permission_group IN ('director', 'president', 'vice_president', 'treasurer') OR is_admin = true)
    )
  );

DROP POLICY IF EXISTS "invoice_items_delete" ON invoice_items;
CREATE POLICY "invoice_items_delete" ON invoice_items
  FOR DELETE TO authenticated
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'president', 'vice_president', 'treasurer') OR is_admin = true)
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
        AND (permission_group IN ('director', 'president', 'vice_president', 'treasurer') OR is_admin = true)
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
        AND (permission_group IN ('director', 'president', 'vice_president', 'treasurer') OR is_admin = true)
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
        AND (permission_group IN ('director', 'president', 'vice_president', 'treasurer') OR is_admin = true)
    )
  );

-- ============================================================
-- ledger_entries（在籍条件と TO authenticated を新たに付ける）
-- ============================================================
DROP POLICY IF EXISTS "ledger_entries_select_admin_treasurer" ON ledger_entries;
CREATE POLICY "ledger_entries_select_admin_treasurer" ON ledger_entries
  FOR SELECT TO authenticated
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'president', 'vice_president', 'treasurer') OR is_admin = true)
    )
  );

DROP POLICY IF EXISTS "ledger_entries_insert" ON ledger_entries;
CREATE POLICY "ledger_entries_insert" ON ledger_entries
  FOR INSERT TO authenticated
  WITH CHECK (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'president', 'vice_president', 'treasurer') OR is_admin = true)
    )
  );

DROP POLICY IF EXISTS "ledger_entries_update" ON ledger_entries;
CREATE POLICY "ledger_entries_update" ON ledger_entries
  FOR UPDATE TO authenticated
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'president', 'vice_president', 'treasurer') OR is_admin = true)
    )
  );

COMMIT;
