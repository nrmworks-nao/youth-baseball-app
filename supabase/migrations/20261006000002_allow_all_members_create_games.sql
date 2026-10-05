-- 在籍中のメンバー全員（役割を問わない）が試合登録できるようにする
-- 20261006000001 の保護者用ポリシーを、在籍中メンバー全員用に置き換える。
-- UPDATE / DELETE / ライブ入力 / player_game_stats のポリシーは変更しない。

BEGIN;

DROP POLICY IF EXISTS "games_insert_parent" ON games;
DROP POLICY IF EXISTS "games_insert_member" ON games;
CREATE POLICY "games_insert_member" ON games
  FOR INSERT TO authenticated
  WITH CHECK (
    created_by = auth.uid()
    AND team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
    )
  );

DROP POLICY IF EXISTS "game_lineups_insert_parent" ON game_lineups;
DROP POLICY IF EXISTS "game_lineups_insert_member" ON game_lineups;
CREATE POLICY "game_lineups_insert_member" ON game_lineups
  FOR INSERT TO authenticated
  WITH CHECK (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
    )
    AND EXISTS (
      SELECT 1 FROM games g
      WHERE g.id = game_lineups.game_id
        AND g.team_id = game_lineups.team_id
        AND g.created_by = auth.uid()
    )
    AND EXISTS (
      SELECT 1 FROM players p
      WHERE p.id = game_lineups.player_id
        AND p.team_id = game_lineups.team_id
    )
  );

COMMIT;
