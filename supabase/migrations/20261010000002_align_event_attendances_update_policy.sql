-- =====================================================================================
-- event_attendances_update をリポジトリの最新定義（20260501000002_fix_event_attendances_rls.sql）にそろえる（2026-10-10）
--   本番の event_attendances_update は 20260403000001_fix_rls_is_admin.sql の定義のままだった
--   （captain が更新できない・在籍中〔is_active = true〕の条件がない・WITH CHECK がない）ため、
--   20260501000002 と同じ定義（USING・WITH CHECK）で再作成する。
--   家族の代理入力の条件（is_family_guardian、20261010000001）は UPDATE には追加しない
--   （家族の回答済み行を他の保護者が更新できないことを DB 側で保証するため）。
--   他のポリシー・関数・インデックスは変更しない
-- =====================================================================================

DROP POLICY IF EXISTS "event_attendances_update" ON event_attendances;
CREATE POLICY "event_attendances_update" ON event_attendances FOR UPDATE
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'vice_president', 'captain', 'coach') OR is_admin = true)
    )
    OR user_id = auth.uid()
    OR player_id IN (SELECT player_id FROM user_children WHERE user_id = auth.uid())
  )
  WITH CHECK (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'vice_president', 'captain', 'coach') OR is_admin = true)
    )
    OR user_id = auth.uid()
    OR player_id IN (SELECT player_id FROM user_children WHERE user_id = auth.uid())
  );
