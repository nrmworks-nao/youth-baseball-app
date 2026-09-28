-- =====================================================================================
-- 商品リクエスト（product_requests）の宛先をサイト管理者に変更（2026-09-28）
--
-- 背景:
--   20260923000002 で作った product_requests は「チーム単位でチーム管理者（team_members.is_admin）が
--   承認・却下する」設計だった。20260928000003 でショップの商品管理をサイト管理者
--   （platform_admins / public.is_site_admin()）に移したため、商品リクエストも全チーム分が
--   サイト管理者に直接届き、サイト管理者だけが承認・却下する形に揃える。
--   現状のポリシーでは、在籍メンバー全員がチームのリクエストを全件読め（select_team）、
--   チーム管理者が承認・却下できる（update_admin）。
--
-- 方針:
--   1. SELECT / UPDATE（と ALL）のポリシーを名前に依存せず全削除し、次で再作成する。
--        SELECT: リクエストした本人（requested_by = auth.uid()）の行、またはサイト管理者なら全チーム分
--        UPDATE: サイト管理者のみ（USING / WITH CHECK とも is_site_admin()）
--      チーム管理者・同じチームの他のメンバーは閲覧も更新もできなくなる。
--      INSERT（product_requests_insert_member: 本人名義かつ在籍チーム）は変更しない。
--      本人による UPDATE（取り下げ等）と DELETE は仕様にないため作らない
--      （DELETE ポリシーが既にあれば削除せず NOTICE で知らせる）。
--   2. UPDATE で書き換えられる列を status だけにする（列単位の権限）。
--      RLS は行単位の制御しかできず、UPDATE ポリシーだけではサイト管理者が
--      product_name / product_url / team_id / requested_by まで書き換えられる。
--      リクエスト内容（誰がどのチームから何を頼んだか）は記録として変えない前提のため、
--      authenticated / anon からテーブル単位の UPDATE を剥がし、UPDATE (status) だけを付与する。
--      アプリの更新は .update({ status }) のみなので影響しない。
--      ※ 将来 UPDATE で書く列（対応日時など）を足すときは、ここに GRANT UPDATE (列) を追加すること。
--   3. サイト管理者用の一覧関数 public.get_product_requests_for_site_admin() を用意する。
--      users の SELECT ポリシーは「本人」と「同じチームのメンバー」だけのため、
--      サイト管理者は他チームのリクエスト者の display_name を埋め込みで読めない。
--      teams も今は teams_select_by_invite_code で読めるが、招待コードの有無に依存させない。
--      users / teams の RLS をサイト管理者向けに広げると、users の email / phone など
--      一覧に不要な個人情報まで全チーム分読めてしまうため、RLS は広げず、
--      SECURITY DEFINER の関数で一覧に必要な列（チーム名・表示名）だけを返す。
--      サイト管理者以外が呼んだ場合は 0 行ではなく例外（42501）にする。
--
-- 適用手順（本番）: Supabase SQL Editor で本ファイルをそのまま実行する（冪等）。
--   20260928000003（platform_admins / is_site_admin()）の適用後に実行すること。
--   アプリ側（一覧取得を本関数に切り替える変更）の push より先に適用すること。
-- =====================================================================================

-- ============================================================
-- 1. SELECT / UPDATE / ALL のポリシーを全削除（名前に依存しない）
-- ============================================================
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT policyname, cmd
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'product_requests'
      AND cmd IN ('SELECT', 'UPDATE', 'ALL')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.product_requests', r.policyname);
  END LOOP;

  -- DELETE ポリシーは仕様上存在しない想定。あれば削除せずに知らせる
  FOR r IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'product_requests'
      AND cmd = 'DELETE'
  LOOP
    RAISE NOTICE 'product_requests に DELETE ポリシー % があります（本マイグレーションでは変更しません）', r.policyname;
  END LOOP;
END $$;

-- ============================================================
-- 1'. SELECT / UPDATE を再作成
-- ============================================================
-- SELECT: リクエストした本人は自分の分、サイト管理者は全チーム分
CREATE POLICY "product_requests_select_own_or_site_admin" ON public.product_requests
  FOR SELECT TO authenticated
  USING (requested_by = auth.uid() OR public.is_site_admin());

-- UPDATE（承認・却下）: サイト管理者のみ
CREATE POLICY "product_requests_update_site_admin" ON public.product_requests
  FOR UPDATE TO authenticated
  USING (public.is_site_admin())
  WITH CHECK (public.is_site_admin());

-- ============================================================
-- 2. UPDATE できる列を status に限定（列単位の権限）
-- ============================================================
REVOKE UPDATE ON public.product_requests FROM anon, authenticated;
GRANT UPDATE (status) ON public.product_requests TO authenticated;

-- ============================================================
-- 3. サイト管理者用の一覧関数
-- ============================================================
-- users / teams の RLS はサイト管理者向けに広げない（広げると users の email / phone 等が
-- 全チーム分サイト管理者に見えてしまう）。代わりに本関数で一覧に必要な列だけを返す。
-- 返す列を増やすときも、個人情報（email / phone 等）は含めないこと。
CREATE OR REPLACE FUNCTION public.get_product_requests_for_site_admin()
RETURNS TABLE (
  id UUID,
  team_id UUID,
  team_name TEXT,
  requested_by UUID,
  requester_name TEXT,
  product_name TEXT,
  product_url TEXT,
  status TEXT,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NOT public.is_site_admin() THEN
    RAISE EXCEPTION 'サイト管理者のみ実行できます'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    pr.id,
    pr.team_id,
    t.name::TEXT,
    pr.requested_by,
    u.display_name::TEXT,
    pr.product_name,
    pr.product_url,
    pr.status,
    pr.created_at
  FROM public.product_requests pr
  LEFT JOIN public.teams t ON t.id = pr.team_id
  LEFT JOIN public.users u ON u.id = pr.requested_by
  ORDER BY pr.created_at DESC, pr.id DESC;
END;
$$;

ALTER FUNCTION public.get_product_requests_for_site_admin() OWNER TO postgres;

COMMENT ON FUNCTION public.get_product_requests_for_site_admin() IS
  'サイト管理者用: 全チームの商品リクエスト一覧（チーム名・リクエスト者の表示名付き、新しい順）。'
  'users / teams の RLS を広げずに必要な列だけ返すため SECURITY DEFINER。サイト管理者以外は 42501';

-- EXECUTE は authenticated のみ。Supabase の既定権限（ALTER DEFAULT PRIVILEGES）で
-- anon / service_role にも自動付与されるため、明示的に剥がす（サーバー API からは使わない）
REVOKE ALL ON FUNCTION public.get_product_requests_for_site_admin() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_product_requests_for_site_admin() FROM anon, service_role;
GRANT EXECUTE ON FUNCTION public.get_product_requests_for_site_admin() TO authenticated;
