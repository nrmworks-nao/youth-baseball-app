-- fee_settings_select_team（会費設定のチーム全員向け SELECT）に在籍条件を追加
--
-- 背景:
--   fee_settings_select_team は「チームのメンバーなら会費設定を閲覧できる」ポリシーだが、team_members のサブクエリに
--   在籍条件（is_active = true）がなく、roles = {public} のままだった。そのため is_active = false の team_members 行
--   （退団済み・承認待ち）しか持たないユーザーも、そのチームの会費設定を閲覧できた。
--   20260923000006 で会計の管理用ポリシー14本には在籍条件と TO authenticated を付けたが、本ポリシーは管理者向けではない
--   （チーム全員向け）ため対象外とし、既知の課題として残していた。本ファイルでそれを解消する。
--
-- 方針:
--   - DROP POLICY IF EXISTS → CREATE POLICY で作り直し、サブクエリに AND is_active = true を足して TO authenticated を付ける。
--   - ロール条件は付けない（在籍中のチームメンバー全員向けのまま）。
--   - fee_settings 自身にも is_active 列（会費設定の有効・無効）があるが、サブクエリ内の is_active は FROM 句の
--     team_members の列に解決される（在籍条件であり、会費設定の有効・無効ではない）。読み違えを防ぐため
--     team_members.is_active と修飾して書く。無効な会費設定の行も、在籍中のメンバーには従来どおり見える。
--   - anon は auth.uid() が NULL でサブクエリがどの行にも一致しないため、TO authenticated による実質的な挙動の変化はない。
--
-- 影響:
--   - fee_settings を読むのは請求作成（src/app/(main)/accounting/invoices/create/page.tsx）と会費設定
--     （src/app/(main)/accounting/fees/page.tsx）の画面のみで、どちらも会計の5ロール（在籍中のサイト管理者・監督・
--     会長・副会長・会計）向けの画面。管理用の INSERT / UPDATE（20260923000006）も在籍中の5ロールに限られるため、
--     変化は「退団済み・承認待ちのメンバーが会費設定を閲覧できなくなる」ことだけ。
--
-- 対象外（変更しない）: fee_settings_insert / fee_settings_update（20260923000006 で在籍条件・5ロール済み）。
--   fee_settings に DELETE ポリシーはなく、新設しない。
--
-- 適用手順（本番）: Supabase SQL Editor または Management API で本ファイルをそのまま実行する（冪等）。
--   20260923000006 の後に適用すること。

BEGIN;

DROP POLICY IF EXISTS "fee_settings_select_team" ON fee_settings;
CREATE POLICY "fee_settings_select_team" ON fee_settings
  FOR SELECT TO authenticated
  USING (
    team_id IN (
      SELECT team_members.team_id FROM team_members
      WHERE team_members.user_id = auth.uid()
        AND team_members.is_active = true
    )
  );

COMMIT;
