-- event_attendances の INSERT/UPDATE ポリシーに captain を追加
-- 20260403000001_fix_rls_is_admin.sql では captain が欠落していたため修正
-- 2026-05-01: UPDATE ポリシーに WITH CHECK 追加・is_active = true 条件を統一

DROP POLICY IF EXISTS "event_attendances_insert" ON event_attendances;
CREATE POLICY "event_attendances_insert" ON event_attendances FOR INSERT WITH CHECK (
  team_id IN (
    SELECT team_id FROM team_members
    WHERE user_id = auth.uid()
      AND is_active = true
      AND (permission_group IN ('director', 'vice_president', 'captain', 'coach') OR is_admin = true)
  )
  OR user_id = auth.uid()
  OR player_id IN (SELECT player_id FROM user_children WHERE user_id = auth.uid())
);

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
