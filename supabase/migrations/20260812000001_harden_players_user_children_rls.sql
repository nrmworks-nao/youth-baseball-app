-- 管理者による選手登録機能の追加に伴う players / user_children の RLS 強化
--
-- 背景:
--   管理者が選手（子供）を直接登録・編集し、保護者を紐づける機能を追加した。
--   正規の書き込み経路は service_role API（/api/teams/players、
--   /api/teams/players/guardians）でチーム整合性を検証しているが、
--   PostgREST 直叩きに対する RLS 側の防御に以下の欠落があるため塞ぐ。
--
--   1. players の UPDATE ポリシーが USING のみで WITH CHECK を持たない
--      → 更新後の行が検査されないため、director / coach / 保護者が
--        自分の選手の team_id を他チームへ付け替えられる（越境データ混入）
--   2. user_children の INSERT ポリシー（director 枝）が team_id しか見ない
--      → 対象選手が別チームでも、紐づける保護者が非メンバーでも INSERT でき、
--        チームを跨いだ保護者-選手紐づけを作れる。紐づけが成立すると
--        avatars 書き込み・player_measurements 閲覧が越境する
--        （20260810000005 / 20260810000007 で塞いだ経路の別入口）
--
-- 既存の正規フローへの影響:
--   user_children の INSERT は全て service_role API 経由（20260810000007 の
--   設計判断）で RLS を経由しないため、本強化による機能影響はない。

-- ============================================================
-- players: UPDATE に WITH CHECK を追加（team_id 付け替えの遮断）
-- ============================================================
DROP POLICY IF EXISTS "players_update_admin_manager" ON players;
CREATE POLICY "players_update_admin_manager" ON players
  FOR UPDATE
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND (permission_group IN ('director', 'coach') OR is_admin = true)
    )
  )
  WITH CHECK (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND (permission_group IN ('director', 'coach') OR is_admin = true)
    )
  );

DROP POLICY IF EXISTS "players_update_admin_manager_parent" ON players;
CREATE POLICY "players_update_admin_manager_parent" ON players
  FOR UPDATE
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND (permission_group IN ('director', 'coach', 'vice_president') OR is_admin = true)
    )
    OR id IN (
      SELECT player_id FROM user_children WHERE user_id = auth.uid()
    )
  )
  WITH CHECK (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND (permission_group IN ('director', 'coach', 'vice_president') OR is_admin = true)
    )
    -- 保護者枝: 自分の子であることに加え、更新後の team_id も
    -- 自分が紐づいているチームに限定する（他チームへの付け替え遮断）
    OR (
      id IN (SELECT player_id FROM user_children WHERE user_id = auth.uid())
      AND team_id IN (SELECT team_id FROM user_children WHERE user_id = auth.uid())
    )
  );

-- ============================================================
-- user_children: INSERT に選手・保護者のチーム整合性チェックを追加
-- ============================================================
DROP POLICY IF EXISTS "user_children_insert" ON user_children;
CREATE POLICY "user_children_insert" ON user_children
  FOR INSERT
  WITH CHECK (
    -- 実行者が対象チームの director / サイト管理者であること
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND (permission_group = 'director' OR is_admin = true)
    )
    -- 紐づける選手が同じチームに属していること
    AND EXISTS (
      SELECT 1 FROM players p
      WHERE p.id = user_children.player_id
        AND p.team_id = user_children.team_id
    )
    -- 紐づける保護者が同じチームの在籍メンバーであること
    AND EXISTS (
      SELECT 1 FROM team_members tm
      WHERE tm.user_id = user_children.user_id
        AND tm.team_id = user_children.team_id
        AND tm.is_active = true
    )
  );
