-- game_play_by_play / game_substitutions の書き込みポリシーに is_admin と game_id ↔ team_id の整合性検証を追加し、
-- games の INSERT / UPDATE ポリシーも同じ主体条件に揃える
-- （ライブスコア入力でプレー登録が「保存に失敗しました」になる不具合の修正）
--
-- 背景:
--   UI 側のスコアブック管理権限 canManageScorebook()（src/hooks/usePermission.ts）は
--   hasPermission(["director", "coach"]) で判定しており、hasPermission は is_admin = TRUE の
--   ユーザーを常に許可する（サイト管理者は permission_group と独立）。
--   一方 game_play_by_play / game_substitutions の書き込みポリシーは
--   permission_group IN ('director', 'coach') のみで is_admin を含まず、
--   「permission_group = 'parent' かつ is_admin = TRUE」のユーザーのプレー登録 INSERT が
--   42501「new row violates row-level security policy」（PostgREST では 403）で失敗していた
--   （本番の postgres_logs / edge_logs で 2026-09-05 に発生を確認）。
--
--   games の書き込みポリシーは、本番（SQL Editor で手動作成）では既に (director / coach OR is_admin) を
--   許可しているが、リポジトリ上は 20260403000001 で追加した is_admin 枝を 20260502000005 の
--   games_update 再作成（WITH CHECK 追加）が落としており、本番とリポジトリが乖離していた。
--   ライブ入力は試合開始・得点欄の都度保存・終了時のスコア確定で games の UPDATE に依存するため、
--   本ファイルで games_insert / games_update も同じ主体条件で作り直し、両者を一致させる。
--
-- 方針:
--   1. 主体条件を UI の canManageScorebook と一致させる（20260901000002 の scorebooks Storage ポリシーと同じ形）:
--        is_active = TRUE AND (permission_group IN ('director', 'coach') OR is_admin = TRUE)
--      在籍中（is_active = TRUE）の要求は 20260502000005 のまま維持する（退団者・承認待ちを除外）。
--      games_insert は最新定義（20260403000001）に is_active が無かったため、本ファイルで新たに追加する
--      （games_update と同じ条件に揃える絞り込み）。
--   2. game_play_by_play / game_substitutions の INSERT / UPDATE / DELETE には
--      「game_id が指す games 行の team_id = 行の team_id」を EXISTS で要求する。
--      FK は RLS を通らないため、これが無いと他チームの director 等が自チームの team_id のまま
--      他チームの試合（公開試合なら anon にも見える）へプレー行を注入できる（子行の team_id 基準の書き込みと、
--      親行 games 基準の公開 SELECT の非対称。20260502000005 からの既存の穴）。
--      サブクエリは呼び出し元権限で評価されるが、自チームの試合は games_select_team で見えるため正規ルートは通る。
--   3. UPDATE ポリシーは USING と同一条件の WITH CHECK を明示し、team_id の付け替え（越境 UPDATE）を防ぐ。
--   4. 全ポリシーに TO authenticated を付け、anon にはポリシー評価をさせない（auth.uid() が NULL のため
--      元々拒否されるが、意図を明示する）。
--   5. SELECT ポリシー（pbp_select_team / pbp_select_public / subs_select_* / games_select_*）は変更しない。
--   6. 本番には 20260502000005 と異なる名前の書き込みポリシー（pbp_insert / pbp_update / pbp_delete /
--      subs_insert / subs_update / subs_delete）が存在するため、新旧どちらの名前も DROP してから作り直す。
--   7. game_play_by_play / game_substitutions の UPDATE ポリシーはアプリからは使用しない（プレー記録は
--      追記 + Undo の DELETE のみ）。本番に存在するため同じ条件で作り直して揃えるが、将来も UPDATE を
--      使う予定がなければ削除（DROP のみ）して改竄面を狭める候補。
--   8. games_delete は 20260403000001 の定義（director OR is_admin）が本番と一致しているため変更しない。
--
-- 20260502000005 の pbp_insert_team / pbp_delete_team / subs_insert_team / games_update の定義は本ファイルで
-- 置換済み。20260502000005 側は該当定義を削除して注記に置き換えてあるため、20260502000005 を単独で
-- 再適用しても本ファイルの定義は巻き戻らない。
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

-- チームメンバー（director / coach / is_admin、在籍中）のみ、自チームの試合に INSERT
CREATE POLICY "pbp_insert_team" ON game_play_by_play
  FOR INSERT TO authenticated
  WITH CHECK (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'coach') OR is_admin = true)
    )
    AND EXISTS (
      SELECT 1 FROM games g
      WHERE g.id = game_play_by_play.game_id
        AND g.team_id = game_play_by_play.team_id
    )
  );

-- チームメンバー（director / coach / is_admin、在籍中）のみ UPDATE（team_id の付け替えは WITH CHECK で防ぐ）
CREATE POLICY "pbp_update_team" ON game_play_by_play
  FOR UPDATE TO authenticated
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'coach') OR is_admin = true)
    )
    AND EXISTS (
      SELECT 1 FROM games g
      WHERE g.id = game_play_by_play.game_id
        AND g.team_id = game_play_by_play.team_id
    )
  )
  WITH CHECK (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'coach') OR is_admin = true)
    )
    AND EXISTS (
      SELECT 1 FROM games g
      WHERE g.id = game_play_by_play.game_id
        AND g.team_id = game_play_by_play.team_id
    )
  );

-- チームメンバー（director / coach / is_admin、在籍中）のみ DELETE（Undo 用）
CREATE POLICY "pbp_delete_team" ON game_play_by_play
  FOR DELETE TO authenticated
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'coach') OR is_admin = true)
    )
    AND EXISTS (
      SELECT 1 FROM games g
      WHERE g.id = game_play_by_play.game_id
        AND g.team_id = game_play_by_play.team_id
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
  FOR INSERT TO authenticated
  WITH CHECK (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'coach') OR is_admin = true)
    )
    AND EXISTS (
      SELECT 1 FROM games g
      WHERE g.id = game_substitutions.game_id
        AND g.team_id = game_substitutions.team_id
    )
  );

CREATE POLICY "subs_update_team" ON game_substitutions
  FOR UPDATE TO authenticated
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'coach') OR is_admin = true)
    )
    AND EXISTS (
      SELECT 1 FROM games g
      WHERE g.id = game_substitutions.game_id
        AND g.team_id = game_substitutions.team_id
    )
  )
  WITH CHECK (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'coach') OR is_admin = true)
    )
    AND EXISTS (
      SELECT 1 FROM games g
      WHERE g.id = game_substitutions.game_id
        AND g.team_id = game_substitutions.team_id
    )
  );

CREATE POLICY "subs_delete_team" ON game_substitutions
  FOR DELETE TO authenticated
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'coach') OR is_admin = true)
    )
    AND EXISTS (
      SELECT 1 FROM games g
      WHERE g.id = game_substitutions.game_id
        AND g.team_id = game_substitutions.team_id
    )
  );

-- =====================
-- games（INSERT / UPDATE を同じ主体条件に揃える。games_delete は変更しない）
-- =====================
DROP POLICY IF EXISTS "games_insert" ON games;
CREATE POLICY "games_insert" ON games
  FOR INSERT TO authenticated
  WITH CHECK (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'coach') OR is_admin = true)
    )
  );

DROP POLICY IF EXISTS "games_update" ON games;
CREATE POLICY "games_update" ON games
  FOR UPDATE TO authenticated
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

COMMIT;
