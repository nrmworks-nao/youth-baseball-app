-- ============================================================
-- player_goals / team_challenges の RLS ポリシー整備
-- ============================================================
-- 背景:
--   1. 両テーブルに DELETE ポリシーが無く、UI から削除できない
--   2. team_challenges UPDATE が director/coach のみで、仕様
--      （director/coach/captain/vice_president/president/is_admin）より狭い
--   3. player_goals UPDATE が 親(user_children) OR director/coach で広く、
--      仕様（保護者本人 OR is_admin）より広い
--
-- 修正:
--   - team_challenges: UPDATE/DELETE を仕様に合わせて拡張
--   - player_goals: UPDATE を 親 OR is_admin に絞り、DELETE も同条件で追加

-- ----------------------------------------
-- team_challenges
-- ----------------------------------------

-- 既存 UPDATE ポリシーを置き換え
DROP POLICY IF EXISTS "team_challenges_update" ON team_challenges;

CREATE POLICY "team_challenges_update" ON team_challenges
  FOR UPDATE USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND (
          permission_group IN (
            'director', 'coach', 'captain', 'vice_president', 'president'
          )
          OR is_admin = true
        )
    )
  );

-- DELETE ポリシーを新規追加
DROP POLICY IF EXISTS "team_challenges_delete" ON team_challenges;

CREATE POLICY "team_challenges_delete" ON team_challenges
  FOR DELETE USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND (
          permission_group IN (
            'director', 'coach', 'captain', 'vice_president', 'president'
          )
          OR is_admin = true
        )
    )
  );

-- ----------------------------------------
-- player_goals
-- ----------------------------------------

-- 既存 UPDATE ポリシーを 親 OR is_admin に絞る
DROP POLICY IF EXISTS "player_goals_update" ON player_goals;

CREATE POLICY "player_goals_update" ON player_goals
  FOR UPDATE USING (
    player_id IN (
      SELECT player_id FROM user_children WHERE user_id = auth.uid()
    )
    OR team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid() AND is_admin = true
    )
  );

-- DELETE ポリシーを新規追加（同条件）
DROP POLICY IF EXISTS "player_goals_delete" ON player_goals;

CREATE POLICY "player_goals_delete" ON player_goals
  FOR DELETE USING (
    player_id IN (
      SELECT player_id FROM user_children WHERE user_id = auth.uid()
    )
    OR team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid() AND is_admin = true
    )
  );
