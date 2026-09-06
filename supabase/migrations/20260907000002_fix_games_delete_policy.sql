-- games の DELETE ポリシーを現行ロール名 + is_admin に修正（試合詳細画面の「この試合を削除」機能の前提）
--
-- 背景:
--   本番の games_delete は SQL Editor で手動作成された「director OR is_admin」（在籍条件なし・roles=public）で、
--   リポジトリ上の最新定義（20260403000001、同条件）とも UI の編集権限 canEditGame（director / coach / is_admin）
--   とも一致していなかった。coach は編集できるのに削除できず、退団済み（is_active = false）の元 director が
--   削除できる状態だった。
--
-- 方針:
--   - games_delete の主体条件を games_insert / games_update（20260906000002）と同じ
--       is_active = TRUE AND (permission_group IN ('director', 'coach') OR is_admin = TRUE)
--     に揃え、TO authenticated を付ける。
--   - games を参照する外部キーは変更しない。game_lineups / game_scorebook_images / player_game_stats /
--     game_play_by_play / game_substitutions は ON DELETE CASCADE、best_plays / head_to_head_records は
--     ON DELETE SET NULL（20260331000005 / 20260330000008 の定義どおり）であることを本番の pg_constraint で
--     確認済み（2026-09-07）。試合を削除すると前者の行は消え、後者は試合への参照だけが外れる。
--   - 20260330000003 / 20260330100001 / 20260402000001 / 20260403000001 の games_delete 定義は本ファイルで
--     置換済み（各ファイル側は定義を削除して注記に置換）。
--
-- 適用手順（本番）: Supabase SQL Editor または Management API で本ファイルをそのまま実行する（冪等）。

BEGIN;

DROP POLICY IF EXISTS "games_delete" ON games;
CREATE POLICY "games_delete" ON games
  FOR DELETE TO authenticated
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'coach') OR is_admin = true)
    )
  );

COMMIT;
