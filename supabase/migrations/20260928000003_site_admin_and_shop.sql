-- =====================================================================================
-- サイト管理者（全チーム横断）の新設とショップ権限の移行（2026-09-28）
--
-- 背景:
--   20260928000001 で team_members.is_admin を「チーム管理者」と位置づけ直し、役員に自動付与した。
--   ショップ（shop_categories / shop_products / shop_product_images / shop_product_links と
--   team-assets バケットの shop/ パス）は全チーム共通の機能だが、書き込み権限が
--   「いずれかのチームのチーム管理者」のままで、全チームの役員が編集できる状態になっている。
--
-- 方針:
--   1. platform_admins テーブル（チームに属さないサイト管理者）を新設する。
--      アプリからの登録・変更・削除は不可（書き込みポリシーを作らず、テーブル権限も剥がす）。
--      登録は SQL Editor からのみ行う。本人は自分の行のみ SELECT 可。
--   2. 判定関数 public.is_site_admin() を用意する（SECURITY DEFINER。RLS とアプリの RPC の両方から使う）。
--   3. ショップ4テーブルの書き込みポリシー（SELECT 以外）を名前に依存せず全削除し、
--      INSERT / UPDATE / DELETE を is_site_admin() のみで再作成する。
--   4. shop_products の SELECT を「公開中（is_active）の商品 or サイト管理者」に絞る。
--      従来は認証済み全員が非公開商品も閲覧できた（管理画面用の全商品取得はサイト管理者のみが使う）。
--      shop_categories / shop_product_images / shop_product_links の SELECT は変更しない。
--   5. team-assets の4ポリシーの shop/ 枝を is_site_admin() に置き換える。
--      {teamId}/... 枝（在籍中の director / チーム管理者）は 20260901000001 と同じ定義のまま。
--   6. 駿河 直也（users.display_name = '駿河 直也'）をサイト管理者に登録する。
--      該当ユーザーが 2 名以上の場合は例外で全体をロールバックする（誰を登録するか決められないため）。
--      該当ユーザーが 0 名の場合は NOTICE を出して登録をスキップし、適用を続ける
--      （2026-12-10、Issue #135。以前は 0 名でも例外にしていたため、本番のデータを持たない
--        新規環境＝開発用プロジェクトでは本ファイルを適用できなかった）。
--      スキップした環境ではサイト管理者が 0 人になる。ショップを編集する人が必要なら、
--      SQL Editor から platform_admins に登録する（docs/OPERATIONS.md 6.3）。
--      本番は適用済み（該当 1 名で登録済み）のため、この変更の影響はない。
--
-- 対象外: team_pinned_products（チームおすすめ）はチーム単位の機能のため変更しない。
--
-- 適用手順（本番）: Supabase SQL Editor で本ファイルをそのまま実行する（冪等）。
--   20260928000001 の適用後に実行すること。
-- =====================================================================================

-- ============================================================
-- 1. platform_admins
-- ============================================================
CREATE TABLE IF NOT EXISTS public.platform_admins (
  user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.platform_admins IS
  'サイト管理者（全チーム横断）。登録・削除は SQL Editor からのみ行う。アプリからは書き込み不可';

ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;

-- 書き込みはテーブル権限レベルでも不可にする（RLS の書き込みポリシーも作らない）
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.platform_admins FROM anon, authenticated;
REVOKE ALL ON public.platform_admins FROM anon;

DROP POLICY IF EXISTS "platform_admins_select_own" ON public.platform_admins;
CREATE POLICY "platform_admins_select_own" ON public.platform_admins
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- ============================================================
-- 2. 判定関数
-- ============================================================
CREATE OR REPLACE FUNCTION public.is_site_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.platform_admins WHERE user_id = auth.uid()
  );
$$;

ALTER FUNCTION public.is_site_admin() OWNER TO postgres;

COMMENT ON FUNCTION public.is_site_admin() IS
  'auth.uid() がサイト管理者（platform_admins に登録済み）かどうか。RLS とアプリの RPC から使う';

REVOKE ALL ON FUNCTION public.is_site_admin() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.is_site_admin() FROM anon;
GRANT EXECUTE ON FUNCTION public.is_site_admin() TO authenticated, service_role;

-- ============================================================
-- 3. ショップ4テーブルの書き込みポリシーを全削除（名前に依存しない）
-- ============================================================
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('shop_categories', 'shop_products', 'shop_product_images', 'shop_product_links')
      AND cmd <> 'SELECT'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', r.policyname, r.tablename);
  END LOOP;
END $$;

-- ============================================================
-- 3'. 書き込みポリシーをサイト管理者のみで再作成
-- ============================================================
-- shop_categories
CREATE POLICY "shop_categories_insert_site_admin" ON public.shop_categories
  FOR INSERT TO authenticated WITH CHECK (public.is_site_admin());
CREATE POLICY "shop_categories_update_site_admin" ON public.shop_categories
  FOR UPDATE TO authenticated USING (public.is_site_admin()) WITH CHECK (public.is_site_admin());
CREATE POLICY "shop_categories_delete_site_admin" ON public.shop_categories
  FOR DELETE TO authenticated USING (public.is_site_admin());

-- shop_products
CREATE POLICY "shop_products_insert_site_admin" ON public.shop_products
  FOR INSERT TO authenticated WITH CHECK (public.is_site_admin());
CREATE POLICY "shop_products_update_site_admin" ON public.shop_products
  FOR UPDATE TO authenticated USING (public.is_site_admin()) WITH CHECK (public.is_site_admin());
CREATE POLICY "shop_products_delete_site_admin" ON public.shop_products
  FOR DELETE TO authenticated USING (public.is_site_admin());

-- shop_product_images
CREATE POLICY "shop_product_images_insert_site_admin" ON public.shop_product_images
  FOR INSERT TO authenticated WITH CHECK (public.is_site_admin());
CREATE POLICY "shop_product_images_update_site_admin" ON public.shop_product_images
  FOR UPDATE TO authenticated USING (public.is_site_admin()) WITH CHECK (public.is_site_admin());
CREATE POLICY "shop_product_images_delete_site_admin" ON public.shop_product_images
  FOR DELETE TO authenticated USING (public.is_site_admin());

-- shop_product_links
CREATE POLICY "shop_product_links_insert_site_admin" ON public.shop_product_links
  FOR INSERT TO authenticated WITH CHECK (public.is_site_admin());
CREATE POLICY "shop_product_links_update_site_admin" ON public.shop_product_links
  FOR UPDATE TO authenticated USING (public.is_site_admin()) WITH CHECK (public.is_site_admin());
CREATE POLICY "shop_product_links_delete_site_admin" ON public.shop_product_links
  FOR DELETE TO authenticated USING (public.is_site_admin());

-- ============================================================
-- 4. shop_products の SELECT: 公開中 or サイト管理者
-- ============================================================
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'shop_products'
      AND cmd = 'SELECT'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.shop_products', r.policyname);
  END LOOP;
END $$;

CREATE POLICY "shop_products_select_active_or_site_admin" ON public.shop_products
  FOR SELECT TO authenticated
  USING (is_active = true OR public.is_site_admin());

-- ============================================================
-- 5. team-assets: shop/ 枝をサイト管理者に置き換え
-- ============================================================
DROP POLICY IF EXISTS "team-assets: admins can read" ON storage.objects;
CREATE POLICY "team-assets: admins can read"
  ON storage.objects FOR SELECT
  USING (
    bucket_id = 'team-assets'
    AND (
      EXISTS (
        SELECT 1 FROM public.team_members
        WHERE team_members.team_id::text = split_part(name, '/', 1)
          AND team_members.user_id = auth.uid()
          AND team_members.is_active = TRUE
          AND (team_members.permission_group = 'director' OR team_members.is_admin = TRUE)
      )
      OR (split_part(name, '/', 1) = 'shop' AND public.is_site_admin())
    )
  );

DROP POLICY IF EXISTS "team-assets: admins can upload" ON storage.objects;
CREATE POLICY "team-assets: admins can upload"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'team-assets'
    AND (
      EXISTS (
        SELECT 1 FROM public.team_members
        WHERE team_members.team_id::text = split_part(name, '/', 1)
          AND team_members.user_id = auth.uid()
          AND team_members.is_active = TRUE
          AND (team_members.permission_group = 'director' OR team_members.is_admin = TRUE)
      )
      OR (split_part(name, '/', 1) = 'shop' AND public.is_site_admin())
    )
  );

DROP POLICY IF EXISTS "team-assets: admins can update" ON storage.objects;
CREATE POLICY "team-assets: admins can update"
  ON storage.objects FOR UPDATE
  USING (
    bucket_id = 'team-assets'
    AND (
      EXISTS (
        SELECT 1 FROM public.team_members
        WHERE team_members.team_id::text = split_part(name, '/', 1)
          AND team_members.user_id = auth.uid()
          AND team_members.is_active = TRUE
          AND (team_members.permission_group = 'director' OR team_members.is_admin = TRUE)
      )
      OR (split_part(name, '/', 1) = 'shop' AND public.is_site_admin())
    )
  )
  WITH CHECK (
    bucket_id = 'team-assets'
    AND (
      EXISTS (
        SELECT 1 FROM public.team_members
        WHERE team_members.team_id::text = split_part(name, '/', 1)
          AND team_members.user_id = auth.uid()
          AND team_members.is_active = TRUE
          AND (team_members.permission_group = 'director' OR team_members.is_admin = TRUE)
      )
      OR (split_part(name, '/', 1) = 'shop' AND public.is_site_admin())
    )
  );

DROP POLICY IF EXISTS "team-assets: admins can delete" ON storage.objects;
CREATE POLICY "team-assets: admins can delete"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'team-assets'
    AND (
      EXISTS (
        SELECT 1 FROM public.team_members
        WHERE team_members.team_id::text = split_part(name, '/', 1)
          AND team_members.user_id = auth.uid()
          AND team_members.is_active = TRUE
          AND (team_members.permission_group = 'director' OR team_members.is_admin = TRUE)
      )
      OR (split_part(name, '/', 1) = 'shop' AND public.is_site_admin())
    )
  );

-- ============================================================
-- 6. サイト管理者の登録（駿河 直也）
-- ============================================================
DO $$
DECLARE
  v_count INTEGER;
BEGIN
  SELECT count(*) INTO v_count FROM public.users WHERE display_name = '駿河 直也';

  -- 対象がいない環境（新規の開発用プロジェクトなど）では登録をスキップして続行する
  IF v_count = 0 THEN
    RAISE NOTICE 'サイト管理者の登録対象（display_name = 駿河 直也）が 0 件のため、登録をスキップしました。必要な場合は SQL Editor から platform_admins に登録してください';
    RETURN;
  END IF;

  -- 2 件以上は、誰を登録するか決められないため従来どおり例外にする
  IF v_count > 1 THEN
    RAISE EXCEPTION 'サイト管理者の登録対象（display_name = 駿河 直也）が % 件です。1件である必要があります', v_count;
  END IF;

  INSERT INTO public.platform_admins (user_id)
  SELECT id FROM public.users WHERE display_name = '駿河 直也'
  ON CONFLICT (user_id) DO NOTHING;
END $$;
