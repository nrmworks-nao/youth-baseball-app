-- =====================================================================================
-- 選手の課題: 閲覧を在籍中のメンバー全員に広げる（2026-11-21）
--
-- 前提: 20261004000001_player_tasks.sql・20261004000002_player_tasks_edit_delete_admin.sql の適用後に実行する。
--
-- 変更内容:
--   player_tasks の SELECT ポリシーを「そのチームに在籍中（is_active = true）のメンバー全員」に変更する
--   （従来は監督・コーチ・サイト管理者と、その選手に user_children で紐づく保護者だけ）。
--   player_task_comments の SELECT は「親の課題が見える人」（player_task_comments_select）のままなので、
--   コメントも同じ範囲で見えるようになる。
--
-- 変更しないもの:
--   登録・コメント追加・クリア（在籍中の監督・コーチ・サイト管理者）、本文の編集・削除（登録者本人）。
--   チーム外・退団済み（is_active = false）・未ログイン（anon）には引き続き見えない。
--
-- 適用手順（本番）:
--   Supabase SQL Editor または apply_migration で本ファイルをそのまま実行する（冪等。再実行可）。
--   適用後に pg_policies で player_tasks_select の定義を確認すること。
-- =====================================================================================

DROP POLICY IF EXISTS "player_tasks_select" ON player_tasks;
CREATE POLICY "player_tasks_select" ON player_tasks
  FOR SELECT
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
    )
  );
