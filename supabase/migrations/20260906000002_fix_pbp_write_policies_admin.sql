-- game_play_by_play / game_substitutions の書き込みポリシーに is_admin を追加
-- （ライブスコア入力でプレー登録が「保存に失敗しました」になる不具合の修正）
--
-- 背景:
--   UI 側のスコアブック管理権限 canManageScorebook()（src/hooks/usePermission.ts）は
--   hasPermission(["director", "coach"]) で判定しており、hasPermission は is_admin = TRUE の
--   ユーザーを常に許可する（サイト管理者は permission_group と独立）。
--   games の INSERT / UPDATE ポリシーも (director / coach OR is_admin) を許可しているため、
--   「permission_group = 'parent' かつ is_admin = TRUE」のユーザーは試合を開始（status 更新）できる。
--   一方 game_play_by_play / game_substitutions の書き込みポリシーは
--   permission_group IN ('director', 'coach') のみで is_admin を含まず、同ユーザーのプレー登録 INSERT が
--   42501「new row violates row-level security policy」（PostgREST では 403）で失敗していた
--   （本番の postgres_logs / edge_logs で 2026-09-05 に発生を確認）。
--
-- 方針:
--   INSERT / UPDATE / DELETE ポリシーの主体条件を UI の canManageScorebook および games の書き込み
--   ポリシー（20260901000002 の scorebooks Storage ポリシーと同じ形）に一致させる。
--     is_active = TRUE AND (permission_group IN ('director', 'coach') OR is_admin = TRUE)
--   在籍中（is_active = TRUE）の要求は 20260502000005 のまま維持する（退団者・承認待ちを除外）。
--   SELECT ポリシー（pbp_select_team / pbp_select_public / subs_select_*）は変更しない。
--   本番には 20260502000005 と異なる名前の書き込みポリシー（pbp_insert / pbp_update / pbp_delete /
--   subs_insert / subs_update / subs_delete）が存在するため、新旧どちらの名前も DROP してから作り直す。
--   UPDATE ポリシーはアプリからは使用しないが、本番に存在するため同じ条件で作り直して揃える。
--
-- 適用手順（本番）: Supabase SQL Editor または Management API で本ファイルをそのまま実行する（冪等）。

BEGIN;

-- =====================
-- game_play_by_play
-- =====================
DROP POLICY IF EXISTS "pbp_insert" ON game_play_by_play;
DROP POLICY IF EXISTS "pbp_insert_team" ON game_play_by_play;
DROP POLICY IF EXISTS "pbp_update" ON game_play_by_play;
DROP POLICY IF EXISTS "pbp_update_team" ON game_play_by_play;
DROP POLICY IF EXISTS "pbp_delete" ON game_play_by_play;
DROP POLICY IF EXISTS "pbp_delete_team" ON game_play_by_play;

-- チームメンバー（director / coach / is_admin、在籍中）のみ INSERT
CREATE POLICY "pbp_insert_team" ON game_play_by_play
  FOR INSERT WITH CHECK (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'coach') OR is_admin = true)
    )
  );

-- チームメンバー（director / coach / is_admin、在籍中）のみ UPDATE（team_id の付け替えは WITH CHECK で防ぐ）
CREATE POLICY "pbp_update_team" ON game_play_by_play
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

-- チームメンバー（director / coach / is_admin、在籍中）のみ DELETE（Undo 用）
CREATE POLICY "pbp_delete_team" ON game_play_by_play
  FOR DELETE USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'coach') OR is_admin = true)
    )
  );

-- ========================
-- game_substitutions
-- ========================
DROP POLICY IF EXISTS "subs_insert" ON game_substitutions;
DROP POLICY IF EXISTS "subs_insert_team" ON game_substitutions;
DROP POLICY IF EXISTS "subs_update" ON game_substitutions;
DROP POLICY IF EXISTS "subs_update_team" ON game_substitutions;
DROP POLICY IF EXISTS "subs_delete" ON game_substitutions;
DROP POLICY IF EXISTS "subs_delete_team" ON game_substitutions;

CREATE POLICY "subs_insert_team" ON game_substitutions
  FOR INSERT WITH CHECK (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'coach') OR is_admin = true)
    )
  );

CREATE POLICY "subs_update_team" ON game_substitutions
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

CREATE POLICY "subs_delete_team" ON game_substitutions
  FOR DELETE USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'coach') OR is_admin = true)
    )
  );

COMMIT;
