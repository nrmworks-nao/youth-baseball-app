-- 保護者（permission_group = 'parent'）が試合登録（/games/create）をできるようにする
--
-- 背景:
--   試合登録画面は games に1行 INSERT し（createGame）、続けて先発・控え選手を game_lineups に
--   upsert（INSERT ... ON CONFLICT (game_id, player_id) DO UPDATE）する（upsertGameLineup）。
--   本番の games_insert / game_lineups_insert は director / coach / is_admin のみのため、保護者は登録できない。
--
-- 方針:
--   - 既存の games_insert / game_lineups_insert（監督・コーチ・チーム管理者用）は変更せず、
--     保護者用の INSERT ポリシーを別名で追加する（permissive ポリシーは OR で合成される）。
--   - 保護者は在籍中（is_active = true）であり、かつ自分を登録者（created_by = auth.uid()）とする試合のみ登録できる。
--   - game_lineups は、自分が登録した同じチームの試合に対してのみ INSERT できる（他人が登録した試合の
--     ラインナップには追加できない）。選手も同じチームの選手に限る。
--   - UPDATE / DELETE、ライブ入力（game_play_by_play / game_substitutions）、player_game_stats の
--     ポリシーは変更しない。保護者は登録後の試合の編集・削除・ライブ入力はできない（従来どおり監督・コーチ・チーム管理者）。
--     新しい試合では (game_id, player_id) の競合は起きないため、upsert は INSERT 経路のみを通り UPDATE ポリシーは不要。
--
-- 適用手順（本番）: Supabase SQL Editor または Management API で本ファイルをそのまま実行する（冪等）。

BEGIN;

DROP POLICY IF EXISTS "games_insert_parent" ON games;
CREATE POLICY "games_insert_parent" ON games
  FOR INSERT TO authenticated
  WITH CHECK (
    created_by = auth.uid()
    AND team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND permission_group = 'parent'
    )
  );

DROP POLICY IF EXISTS "game_lineups_insert_parent" ON game_lineups;
CREATE POLICY "game_lineups_insert_parent" ON game_lineups
  FOR INSERT TO authenticated
  WITH CHECK (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND permission_group = 'parent'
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
