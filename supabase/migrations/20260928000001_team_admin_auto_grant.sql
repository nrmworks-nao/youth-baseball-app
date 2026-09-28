-- =====================================================================================
-- チーム管理者（team_members.is_admin）の自動付与＋個別付与（2026-09-28）
--
-- 背景:
--   従来の「サイト管理者」（team_members.is_admin）を「チーム管理者」と位置づけ直し、
--   チームの役員（監督 director / 会長 president / 副会長 vice_president）に自動付与する。
--   役員以外にも個別に付与できるようにする。
--   ※ 全チーム横断の「サイト管理者」は別途新設する（本ファイルの対象外）。
--
-- 方針:
--   1. is_admin_manual（個別付与フラグ）を追加する。
--   2. is_admin は「実効フラグ」として残し、BEFORE トリガで常に次の式に正規化する:
--        is_admin = is_active AND (役員である OR is_admin_manual)
--      既存の RLS / API / UI はすべて is_admin を参照しているため、ポリシーの改修は不要。
--      is_active を条件に含めるのは、20260403000001 由来のポリシーの多くが実行者の在籍条件を
--      持たないため。承認待ち（is_active = false）の役員申請者や退団者に is_admin が立つと、
--      それらのポリシー経由でチーム設定等を操作できてしまう。承認・再入団（is_active → true）で
--      自動的に再計算される。
--   3. アプリ改修前の互換: クライアントが is_admin を直接更新した場合（updateMemberAdmin）や、
--      /api/teams/create が作成者を is_admin = true で INSERT した場合は、その値を
--      is_admin_manual に読み替える。これにより、作成者が役員以外の役割を選んでも
--      チーム管理者が0人のチームは作られない。
--      ※ 役員の is_admin を false にする直接更新は、自動付与が優先されるため反映されない。
--   4. チーム管理者0人の防止: 在籍中のチーム管理者が外れる UPDATE（役割変更・個別解除・退会）で
--      そのチームの在籍中チーム管理者が0人になる場合は AFTER トリガで拒否する。
--      DELETE は対象外（クライアントからの DELETE は 20260830000002 で service_role API のみに限定済み。
--      チーム削除・ユーザー削除の CASCADE を妨げないため）。
--   5. 権限昇格の防止: 非 is_admin の管理職用ポリシー（team_members_update_* の管理職枝）は
--      「対象行が is_admin = false」を WITH CHECK に課している。is_admin_manual を true にすると
--      トリガで is_admin が true に再計算されるため WITH CHECK で拒否され、個別付与は
--      現行どおりチーム管理者のみが行える。
--
-- 既存データの移行:
--   - is_admin = true かつ役員以外 → is_admin_manual = true（権限を維持）
--   - 役員 → is_admin_manual = false（自動付与で is_admin = true。移行前 false の役員も管理者になる）
--   - 承認待ち・退団済み行 → is_admin = false（is_admin_manual は保持し、再入団時に復帰）
--
-- 適用手順（本番）: Supabase SQL Editor で本ファイルをそのまま実行する（冪等）。
--   20260830000002 の適用後に実行すること。
-- =====================================================================================

-- ============================================================
-- 1. 個別付与フラグの追加
-- ============================================================
ALTER TABLE team_members
  ADD COLUMN IF NOT EXISTS is_admin_manual BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN team_members.is_admin_manual IS
  'チーム管理者の個別付与フラグ。役員（director / president / vice_president）以外に付与する場合に true';

COMMENT ON COLUMN team_members.is_admin IS
  'チーム管理者の実効フラグ（トリガで自動計算）: is_active AND (役員 OR is_admin_manual)。直接更新しないこと';

-- ============================================================
-- 2. 役員判定
-- ============================================================
CREATE OR REPLACE FUNCTION public.is_officer_role(p_permission_group TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public
AS $$
  SELECT COALESCE(p_permission_group IN ('director', 'president', 'vice_president'), false);
$$;

-- ============================================================
-- 3. is_admin の正規化トリガ（BEFORE INSERT / UPDATE）
-- ============================================================
CREATE OR REPLACE FUNCTION public.team_members_sync_is_admin()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_officer BOOLEAN := public.is_officer_role(NEW.permission_group::text);
BEGIN
  NEW.is_admin_manual := COALESCE(NEW.is_admin_manual, false);

  IF TG_OP = 'INSERT' THEN
    -- 互換: is_admin = true で INSERT された非役員（チーム作成者等）は個別付与として扱う
    IF COALESCE(NEW.is_admin, false) AND NOT v_officer THEN
      NEW.is_admin_manual := true;
    END IF;
  ELSE
    -- 互換: is_admin_manual を触らずに is_admin だけ更新された場合は個別付与の変更として扱う
    IF NEW.is_admin_manual IS NOT DISTINCT FROM OLD.is_admin_manual
       AND NEW.is_admin IS DISTINCT FROM OLD.is_admin THEN
      NEW.is_admin_manual := COALESCE(NEW.is_admin, false);
    END IF;
  END IF;

  NEW.is_admin := COALESCE(NEW.is_active, false) AND (v_officer OR NEW.is_admin_manual);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sync_is_admin_team_members ON team_members;
CREATE TRIGGER sync_is_admin_team_members
  BEFORE INSERT OR UPDATE ON team_members
  FOR EACH ROW
  EXECUTE FUNCTION public.team_members_sync_is_admin();

-- ============================================================
-- 4. 既存データの移行（ガードトリガ作成前に実行する）
--    UPDATE で is_admin_manual を確定させ、同時に上記トリガで is_admin を再計算する
-- ============================================================
UPDATE team_members
SET is_admin_manual = (is_admin OR is_admin_manual) AND NOT public.is_officer_role(permission_group::text);

-- ============================================================
-- 5. チーム管理者0人の防止（AFTER UPDATE）
--    実行者の RLS（get_my_team_ids は在籍チームのみ）に左右されず件数を数えるため SECURITY DEFINER。
--    自分自身を退会させた直後は実行者から自チームの行が見えなくなるため、INVOKER だと誤判定する。
-- ============================================================
CREATE OR REPLACE FUNCTION public.team_members_guard_last_admin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.teams WHERE id = OLD.team_id) THEN
    RETURN NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.team_members
    WHERE team_id = OLD.team_id
      AND is_active = true
      AND is_admin = true
  ) THEN
    RAISE EXCEPTION 'チーム管理者は最低1名必要です。先に別のメンバーをチーム管理者に設定してください'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NULL;
END;
$$;

ALTER FUNCTION public.team_members_guard_last_admin() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.team_members_guard_last_admin() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_last_admin_team_members ON team_members;
CREATE TRIGGER guard_last_admin_team_members
  AFTER UPDATE ON team_members
  FOR EACH ROW
  WHEN (OLD.is_admin AND OLD.is_active AND NOT (NEW.is_admin AND NEW.is_active))
  EXECUTE FUNCTION public.team_members_guard_last_admin();
