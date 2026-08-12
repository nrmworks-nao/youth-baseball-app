-- 管理者による選手登録機能の追加に伴う players / user_children の RLS 強化
--
-- 背景:
--   管理者が選手（子供）を直接登録・編集し、保護者を紐づける機能を追加した。
--   正規の書き込み経路は service_role API（/api/teams/players、
--   /api/teams/players/guardians）でチーム整合性と在籍状態を検証しているが、
--   PostgREST 直叩きに対する RLS 側の防御に以下の欠落があるため塞ぐ。
--
--   1. players_update_admin_manager_parent の保護者枝
--        OR id IN (SELECT player_id FROM user_children WHERE user_id = auth.uid())
--      が id しか制約せず team_id を見ない。
--      PostgreSQL は UPDATE ポリシーに WITH CHECK が無い場合 USING を新行の
--      検査にも暗黙適用するが、この条件は id で判定するため更新後も真のままで、
--      保護者が自分の子の team_id を任意チームへ付け替えられる（越境データ混入）。
--      → 保護者枝に team_id の相関条件を持つ WITH CHECK を明示する。
--        director/coach 枝への WITH CHECK 明示は暗黙適用と同義（no-op）だが、
--        意図を明確にするため併せて記述する。
--   2. user_children の INSERT ポリシー（director 枝）が team_id しか見ない
--      → 対象選手が別チームでも、紐づける保護者が非メンバーでも INSERT でき、
--        チームを跨いだ保護者-選手紐づけを作れる。紐づけが成立すると
--        avatars 書き込み・player_measurements 閲覧が越境する
--        （20260810000005 / 20260810000007 で塞いだ経路の別入口）
--   3. 実行者（director / coach / vice_president）の枝に is_active = true が無く、
--      退団済みメンバーが旧チームの子供情報を更新・紐づけできる
--      → API 側（requireTeamAdmin）は is_active を検証しているため、
--        RLS 側も揃えて二層で同じ条件にする
--
-- 既存の正規フローへの影響:
--   user_children の INSERT は全て service_role API 経由（20260810000007 の
--   設計判断）で RLS を経由しないため、本強化による機能影響はない。

-- ============================================================
-- players: UPDATE に WITH CHECK と在籍条件を追加
-- ============================================================
DROP POLICY IF EXISTS "players_update_admin_manager" ON players;
CREATE POLICY "players_update_admin_manager" ON players
  FOR UPDATE
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'coach') OR is_admin = true)
    )
  )
  WITH CHECK (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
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
        AND is_active = true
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
        AND is_active = true
        AND (permission_group IN ('director', 'coach', 'vice_president') OR is_admin = true)
    )
    -- 保護者枝: 更新後の team_id を「その子の紐づけが存在するチーム」に限定する。
    -- player_id と相関させることで、複数チームに子を持つ保護者が
    -- 子を別チームへ移すこともできないようにする。
    OR team_id IN (
      SELECT team_id FROM user_children
      WHERE user_id = auth.uid()
        AND player_id = players.id
    )
  );

-- ============================================================
-- user_children: INSERT に選手・保護者のチーム整合性と在籍条件を追加
-- ============================================================
DROP POLICY IF EXISTS "user_children_insert" ON user_children;
CREATE POLICY "user_children_insert" ON user_children
  FOR INSERT
  WITH CHECK (
    -- 実行者が対象チームに在籍する director / サイト管理者であること
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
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
