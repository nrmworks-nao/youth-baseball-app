-- 公開RLS子テーブルに status 制限を追加
-- scheduled（試合予定）時点で選手情報が公開されないようにする
BEGIN;

-- game_lineups: 公開ポリシーに status 制限を追加
-- ※ 20261005000002 で削除している（公開ページのデータは公開 API が service role で取得し、個人成績の設定に従って絞る）
DROP POLICY IF EXISTS "lineups_select_public" ON game_lineups;
CREATE POLICY "lineups_select_public" ON game_lineups
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM games
      WHERE games.id = game_lineups.game_id
        AND games.is_public = true
        AND games.status IN ('in_progress', 'completed')
    )
  );

-- player_game_stats: 公開ポリシーに status 制限を追加
-- ※ 20261005000002 で削除している（公開ページのデータは公開 API が service role で取得し、個人成績の設定に従って絞る）
DROP POLICY IF EXISTS "stats_select_public" ON player_game_stats;
CREATE POLICY "stats_select_public" ON player_game_stats
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM games
      WHERE games.id = player_game_stats.game_id
        AND games.is_public = true
        AND games.status IN ('in_progress', 'completed')
    )
  );

-- game_play_by_play: 公開ポリシーに status 制限を追加
-- ※ 20261005000002 で削除している（公開ページのデータは公開 API が service role で取得し、個人成績の設定に従って絞る）
DROP POLICY IF EXISTS "pbp_select_public" ON game_play_by_play;
CREATE POLICY "pbp_select_public" ON game_play_by_play
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM games
      WHERE games.id = game_play_by_play.game_id
        AND games.is_public = true
        AND games.status IN ('in_progress', 'completed')
    )
  );

-- players: 公開ポリシーに status 制限を追加（試合開始後のみ選手情報公開）
-- ※ 20261004000005 で削除している（公開ページの選手名は公開 API がサーバー側で設定に従って返す）
DROP POLICY IF EXISTS "players_select_public" ON players;
CREATE POLICY "players_select_public" ON players
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM game_lineups
      JOIN games ON games.id = game_lineups.game_id
      WHERE game_lineups.player_id = players.id
        AND games.is_public = true
        AND games.status IN ('in_progress', 'completed')
    )
  );

COMMIT;
