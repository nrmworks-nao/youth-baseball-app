-- =====================================================================================
-- 選手の課題: 登録者本人による編集・削除と、サイト管理者への権限付与（2026-10-04）
--
-- 前提: 20261004000001_player_tasks.sql（player_tasks / player_task_comments）、
--       20260928000003_site_admin_and_shop.sql（public.is_site_admin()。SECURITY DEFINER）の適用後に実行する。
--
-- 変更内容:
--   1. player_tasks に updated_at（本文を編集したときだけ DB の now() が入る。未編集は NULL）を追加する。
--   2. 役割条件を「在籍中（is_active = true）かつ（director / coach または サイト管理者）」に変更する
--      （両テーブルの SELECT・INSERT、player_tasks のクリア用 UPDATE）。
--      サイト管理者は platform_admins に登録された全チーム横断の管理者（public.is_site_admin()）。
--      チーム管理者（team_members.is_admin）だけでは引き続き不可。
--      サイト管理者でも、そのチームに在籍していなければ不可。
--   3. 編集用 UPDATE ポリシー（登録者本人・未クリア・役割条件）を追加する。
--   4. DELETE ポリシー（登録者本人・役割条件。クリア済みも可）を追加する。
--      コメントは外部キーの ON DELETE CASCADE で一緒に削除される。
--   5. トリガ player_tasks_guard_update を変更する。UPDATE ポリシーは OR で効くため、
--      「本文の編集は登録者本人のみ」「本文とクリアの同時変更は不可」などの操作ごとの制限はトリガで行う。
--
-- 権限（変更後）:
--   - 登録: 在籍中の director・coach・サイト管理者
--   - 本文の編集: 登録者本人のみ（役割条件を満たすこと）。未クリアの課題のみ
--   - 削除: 登録者本人のみ（役割条件を満たすこと）。クリア済みも可
--   - コメントの追加: 役割条件を満たす人（未クリアの課題のみ）。コメントの編集・削除は不可
--   - クリア: 役割条件を満たす人（登録者本人でなくても可）
--   - 閲覧: 役割条件を満たす人、およびその選手に user_children で紐づく在籍中の保護者
--
-- 適用手順（本番）:
--   Supabase SQL Editor または apply_migration で本ファイルをそのまま実行する（冪等。再実行可）。
--   適用後に information_schema.columns（player_tasks.updated_at）・pg_policies を確認すること。
-- =====================================================================================

-- ============================================================
-- 1. 列の追加
-- ============================================================
ALTER TABLE player_tasks ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;

COMMENT ON COLUMN player_tasks.updated_at IS
  '本文を最後に編集した日時（DB の now()）。未編集は NULL。クリアでは変わらない';

COMMENT ON TABLE player_tasks IS
  '選手ごとの課題。監督・コーチ・サイト管理者が登録し、クリア（cleared_at / cleared_by）にできる。本文の編集（未クリアのみ）と削除は登録者本人のみ';

COMMENT ON TABLE player_task_comments IS
  '選手の課題への途中経過コメント。監督・コーチ・サイト管理者が未クリアの課題にのみ追加できる。編集・削除は不可（課題の削除で一緒に消える）';

-- ============================================================
-- 2. RLS: player_tasks
-- ============================================================

-- 閲覧: 役割条件を満たす人、またはこの選手に紐づく在籍中の保護者
DROP POLICY IF EXISTS "player_tasks_select" ON player_tasks;
CREATE POLICY "player_tasks_select" ON player_tasks
  FOR SELECT
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'coach') OR public.is_site_admin())
    )
    OR (
      player_id IN (
        SELECT player_id FROM user_children
        WHERE user_id = auth.uid()
          AND team_id = player_tasks.team_id
      )
      AND team_id IN (
        SELECT team_id FROM team_members
        WHERE user_id = auth.uid()
          AND is_active = true
      )
    )
  );

-- 登録: 役割条件を満たす人が、自分を登録者として、同じチームの選手に未クリアの状態で登録する
-- （updated_at は登録時のトリガ player_tasks_set_insert_times で NULL に固定する）
DROP POLICY IF EXISTS "player_tasks_insert" ON player_tasks;
CREATE POLICY "player_tasks_insert" ON player_tasks
  FOR INSERT
  WITH CHECK (
    created_by = auth.uid()
    AND team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'coach') OR public.is_site_admin())
    )
    AND player_id IN (
      SELECT id FROM players WHERE team_id = player_tasks.team_id
    )
    AND cleared_at IS NULL
    AND cleared_by IS NULL
  );

-- 更新（クリア用）: 役割条件を満たす人が未クリアの課題を、自分をクリア者としてクリアにする。
-- 本文の変更・クリアと本文の同時変更・クリア済みの再更新はトリガ（player_tasks_guard_update）で拒否する。
DROP POLICY IF EXISTS "player_tasks_update_clear" ON player_tasks;
CREATE POLICY "player_tasks_update_clear" ON player_tasks
  FOR UPDATE
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'coach') OR public.is_site_admin())
    )
    AND cleared_at IS NULL
  )
  WITH CHECK (
    cleared_by = auth.uid()
    AND cleared_at IS NOT NULL
  );

-- 更新（本文の編集用）: 役割条件を満たす登録者本人が、未クリアの課題の本文を編集する。
-- WITH CHECK で未クリアのままであることも求める（このポリシー経由で他人をクリア者にしたクリアを通さない）。
-- 登録者本人以外による本文の変更・クリアとの同時変更はトリガで拒否する。
DROP POLICY IF EXISTS "player_tasks_update_edit" ON player_tasks;
CREATE POLICY "player_tasks_update_edit" ON player_tasks
  FOR UPDATE
  USING (
    created_by = auth.uid()
    AND cleared_at IS NULL
    AND team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'coach') OR public.is_site_admin())
    )
  )
  WITH CHECK (
    created_by = auth.uid()
    AND cleared_at IS NULL
    AND cleared_by IS NULL
  );

-- 削除: 役割条件を満たす登録者本人（クリア済みも可）。コメントは ON DELETE CASCADE で一緒に削除される
DROP POLICY IF EXISTS "player_tasks_delete" ON player_tasks;
CREATE POLICY "player_tasks_delete" ON player_tasks
  FOR DELETE
  USING (
    created_by = auth.uid()
    AND team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'coach') OR public.is_site_admin())
    )
  );

-- ============================================================
-- 3. RLS: player_task_comments
-- ============================================================
-- 閲覧（player_task_comments_select）は親の課題の RLS に委ねる定義のため変更しない。

-- 追加: 役割条件を満たす人が、自分を投稿者として、同じチームの未クリアの課題に追加する
DROP POLICY IF EXISTS "player_task_comments_insert" ON player_task_comments;
CREATE POLICY "player_task_comments_insert" ON player_task_comments
  FOR INSERT
  WITH CHECK (
    created_by = auth.uid()
    AND team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (permission_group IN ('director', 'coach') OR public.is_site_admin())
    )
    AND task_id IN (
      SELECT id FROM player_tasks
      WHERE team_id = player_task_comments.team_id
        AND cleared_at IS NULL
    )
  );

-- UPDATE / DELETE ポリシーは作らない（コメントの編集・削除は不可）

-- ============================================================
-- 4. トリガ: player_tasks の UPDATE は「本文の編集」か「クリア」のどちらか一方のみ
-- ============================================================
-- RLS をバイパスする service_role を含め、次を拒否する。
--   - 選手・チーム・登録者・登録日時（content・cleared_*・updated_at 以外の列）の変更
--   - クリア済みの課題の更新（本文の編集・クリアの取り消し・クリア者の付け替え）
--   - 本文とクリアの同時変更
--   - 登録者本人（auth.uid()）以外による本文の変更（auth.uid() が NULL の service_role も不可）
-- 日時はクライアントの値を信用しない。本文を変えたときだけ updated_at を now() にし、
-- それ以外では updated_at を元の値に戻す。クリアでは cleared_at を now() にする（従来どおり）。
CREATE OR REPLACE FUNCTION public.player_tasks_guard_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_content_changed BOOLEAN;
  v_clear_changed BOOLEAN;
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.player_id IS DISTINCT FROM OLD.player_id
     OR NEW.team_id IS DISTINCT FROM OLD.team_id
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'player_tasks: 本文の編集とクリア以外の変更はできません'
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.cleared_at IS NOT NULL THEN
    RAISE EXCEPTION 'player_tasks: クリア済みの課題は変更できません'
      USING ERRCODE = 'check_violation';
  END IF;

  v_content_changed := NEW.content IS DISTINCT FROM OLD.content;
  v_clear_changed := NEW.cleared_at IS DISTINCT FROM OLD.cleared_at
    OR NEW.cleared_by IS DISTINCT FROM OLD.cleared_by;

  IF v_content_changed AND v_clear_changed THEN
    RAISE EXCEPTION 'player_tasks: 本文の編集とクリアは同時にできません'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_content_changed THEN
    IF auth.uid() IS NULL OR OLD.created_by IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'player_tasks: 課題の本文は登録した本人だけが編集できます'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    NEW.updated_at := now();
  ELSE
    -- 本文を変えない更新（クリア・変更なし）では編集日時を動かさない
    NEW.updated_at := OLD.updated_at;
  END IF;

  IF v_clear_changed AND NEW.cleared_at IS NOT NULL THEN
    NEW.cleared_at := now();
  END IF;

  RETURN NEW;
END;
$$;

-- トリガ本体は 20261004000001 で作成済み（関数の差し替えのみで反映される）。念のため再作成しておく
DROP TRIGGER IF EXISTS player_tasks_guard_update ON player_tasks;
CREATE TRIGGER player_tasks_guard_update
  BEFORE UPDATE ON player_tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.player_tasks_guard_update();

-- ============================================================
-- 5. トリガ: 登録時は updated_at を NULL にする
-- ============================================================
-- クライアント（RLS をバイパスする service_role を含む）が指定した updated_at は無視し、
-- 登録直後は常に「未編集」（NULL）にする。created_at は従来どおり DB の now() に固定する。
-- player_tasks_set_created_at は player_task_comments と共用のため、player_tasks 専用の関数を分ける。
CREATE OR REPLACE FUNCTION public.player_tasks_set_insert_times()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  NEW.created_at := now();
  NEW.updated_at := NULL;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS player_tasks_set_created_at ON player_tasks;
CREATE TRIGGER player_tasks_set_created_at
  BEFORE INSERT ON player_tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.player_tasks_set_insert_times();
