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
--   3. 実行者の枝に is_active = true が無く、退団済みメンバーが旧チームの
--      子供情報を更新・登録・削除・紐づけ解除できる
--      → API 側（requireTeamAdmin）は is_active を検証しているため、
--        RLS 側も揃えて二層で同じ条件にする。
--        players の INSERT / DELETE、user_children の DELETE も同じ機能スコープの
--        動詞であり、UPDATE だけ塞いでも不変条件が成立しないため併せて対応する。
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

-- ============================================================
-- players: INSERT / DELETE の実行者枝にも在籍条件を追加
-- ============================================================
-- 影響確認: players へのクライアント直接 INSERT の呼び出し元はコードベースに存在せず
-- （grep で 0件）、登録は全て service_role API（/api/teams/join、/api/users/children、
-- /api/teams/players）経由で RLS を通らない。そのため保護者枝への is_active 追加も
-- 招待参加フローを壊さない。
-- なお DELETE には RLS を通るクライアント経路が存在する（members.ts の rejectMember が
-- 承認拒否時に user_children → players を削除する）。実行者がアクティブな director /
-- サイト管理者である正常系は影響を受けず、退団済み director を弾くのが本修正の意図。
DROP POLICY IF EXISTS "players_insert_admin_manager" ON players;
CREATE POLICY "players_insert_admin_manager" ON players
  FOR INSERT
  WITH CHECK (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'coach') OR is_admin = true)
    )
  );

DROP POLICY IF EXISTS "players_insert_admin_manager_parent" ON players;
CREATE POLICY "players_insert_admin_manager_parent" ON players
  FOR INSERT
  WITH CHECK (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'coach') OR is_admin = true)
    )
    OR team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group = 'parent' OR is_admin = true)
    )
  );

-- 選手行のハード DELETE は子供データの破壊的操作のため、退団済み director を除外する
DROP POLICY IF EXISTS "players_delete_admin" ON players;
CREATE POLICY "players_delete_admin" ON players
  FOR DELETE
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group = 'director' OR is_admin = true)
    )
  );

-- ============================================================
-- user_children: DELETE の管理者枝にも在籍条件を追加
-- ============================================================
-- 本人による自己解除（user_id = auth.uid()）の枝は維持する
DROP POLICY IF EXISTS "user_children_delete" ON user_children;
CREATE POLICY "user_children_delete" ON user_children
  FOR DELETE
  USING (
    user_id = auth.uid()
    OR team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group = 'director' OR is_admin = true)
    )
  );
