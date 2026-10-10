-- =====================================================================================
-- 家族（同じ選手に紐づく他の保護者）の出欠代理入力（2026-10-10）
--   1) 保護者行の重複防止（同一保護者1行の保証）
--   2) 家族判定関数 is_family_guardian
--   3) event_attendances_insert に「家族分の保護者行の代理 INSERT」を追加
--   event_attendances_update は変更しない（家族の回答済み行を他の保護者が更新できないことを DB 側でも保証する）
-- =====================================================================================

-- ------------------------------------------------------------------
-- 1) 保護者行の重複防止
--    (event_id, user_id) WHERE player_id IS NULL の部分 UNIQUE インデックスは 20260331000004 で作成済みだが、
--    未適用の環境でも安全に通るよう、20260912000002 と同じく重複行の解消 → 冪等な作成の順で残す。
--    同じ保護者の行が複数ある場合は最新の回答（responded_at が最も新しい行）を残し、古い行を削除する
-- ------------------------------------------------------------------
DELETE FROM event_attendances
WHERE id IN (
  SELECT id
  FROM (
    SELECT
      id,
      row_number() OVER (
        PARTITION BY event_id, user_id
        ORDER BY responded_at DESC NULLS LAST, updated_at DESC, id DESC
      ) AS rn
    FROM event_attendances
    WHERE player_id IS NULL AND user_id IS NOT NULL
  ) ranked
  WHERE ranked.rn > 1
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_event_attendances_event_user
  ON event_attendances (event_id, user_id)
  WHERE player_id IS NULL AND user_id IS NOT NULL;

-- ------------------------------------------------------------------
-- 2) 家族判定関数
--    auth.uid() と target_user_id が、target_team_id のチームで同じ選手（player_id）を
--    user_children で共有しているとき true（自分自身は除く）。
--    双方とも target_team_id に在籍中（team_members.is_active = true）であることも条件にする。
--    user_children / team_members の RLS に依存しないよう SECURITY DEFINER で判定する
-- ------------------------------------------------------------------
CREATE OR REPLACE FUNCTION is_family_guardian(target_user_id uuid, target_team_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    auth.uid() IS NOT NULL
    AND target_user_id IS NOT NULL
    AND target_team_id IS NOT NULL
    AND target_user_id <> auth.uid()
    AND EXISTS (
      SELECT 1
      FROM user_children me
      JOIN user_children fam
        ON fam.player_id = me.player_id
       AND fam.team_id = me.team_id
      JOIN team_members my_tm
        ON my_tm.user_id = me.user_id
       AND my_tm.team_id = me.team_id
       AND my_tm.is_active = true
      JOIN team_members fam_tm
        ON fam_tm.user_id = fam.user_id
       AND fam_tm.team_id = fam.team_id
       AND fam_tm.is_active = true
      WHERE me.user_id = auth.uid()
        AND me.team_id = target_team_id
        AND fam.user_id = target_user_id
    );
$$;

REVOKE ALL ON FUNCTION is_family_guardian(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION is_family_guardian(uuid, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION is_family_guardian(uuid, uuid) TO authenticated;

COMMENT ON FUNCTION is_family_guardian(uuid, uuid) IS
  'auth.uid() と target_user_id が target_team_id で同じ選手を user_children で共有する在籍中の保護者同士なら true（自分自身は false）';

-- ------------------------------------------------------------------
-- 3) event_attendances_insert の再作成
--    最新定義（20260501000002_fix_event_attendances_rls.sql）をそのまま引き継ぎ、
--    家族分の保護者行（player_id IS NULL）の代理 INSERT を OR で追加する。
--    代理 INSERT は responded_by に入力者本人を必須とし、イベントが同じチームのものであることも確認する
-- ------------------------------------------------------------------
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
  OR (
    player_id IS NULL
    AND responded_by = auth.uid()
    AND is_family_guardian(user_id, team_id)
    AND EXISTS (
      SELECT 1 FROM events e
      WHERE e.id = event_attendances.event_id
        AND e.team_id = event_attendances.team_id
    )
  )
);
