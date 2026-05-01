-- events RLS ポリシー修正
-- 1. events_insert: captain と vice_president を追加してフロントエンド権限と統一
-- 2. events_update: WITH CHECK を追加してデータ整合性を保護

-- ============================================================
-- events_insert: captain + vice_president を含む形に統一
-- ============================================================
DROP POLICY IF EXISTS "events_insert" ON events;

CREATE POLICY "events_insert" ON events FOR INSERT
  WITH CHECK (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (
          permission_group IN ('director', 'captain', 'vice_president', 'coach')
          OR is_admin = true
        )
    )
  );

-- ============================================================
-- events_update: WITH CHECK を追加 + 権限グループを統一
-- ============================================================
DROP POLICY IF EXISTS "events_update" ON events;

CREATE POLICY "events_update" ON events FOR UPDATE
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (
          permission_group IN ('director', 'captain', 'vice_president', 'coach')
          OR is_admin = true
        )
    )
  )
  WITH CHECK (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (
          permission_group IN ('director', 'captain', 'vice_president', 'coach')
          OR is_admin = true
        )
    )
  );

-- ============================================================
-- events_delete: 権限グループを統一
-- ============================================================
DROP POLICY IF EXISTS "events_delete" ON events;

CREATE POLICY "events_delete" ON events FOR DELETE
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (
          permission_group IN ('director', 'captain', 'vice_president', 'coach')
          OR is_admin = true
        )
    )
  );
