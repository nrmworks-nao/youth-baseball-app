-- =====================================================================================
-- ショップ 4 テーブルのポリシーを本番（サイト管理者限定）の定義に揃える（2026-12-13、Issue #141）
--
-- 背景:
--   開発プロジェクトは、構築時（2026-12-10）に 20260928000003 を DO ブロックを除いて適用したため、
--   ショップ 4 テーブル（shop_categories / shop_products / shop_product_images / shop_product_links）に、
--   サイト管理者限定にする前の旧ポリシー（各チームの管理者が書き込める *_admin、非公開の商品も読める
--   shop_products_select_all）が残り、本番より緩くなっていた（当時 DO ブロックは対象ユーザー不在で
--   失敗していた。ADR-0125 で修正済み）。
--
-- やること:
--   1. 4 テーブルのポリシーのうち、本番にあるもの（下の 16 個）以外をすべて削除する（名前に依存しない）
--   2. 本番にある 16 個のうち、無いものを作る
--
-- 適用しても変わらない環境:
--   本番と、マイグレーションを先頭から適用した新規環境は、16 個ちょうどがすでにあるため、
--   DROP も CREATE も 1 つも実行されない。何度流しても同じ結果になる。
--
-- 本番の 16 個（2026-12-13 に本番の pg_policies を読み取って確認。定義は 20260330100001 /
-- 20260928000003 と同じ）:
--   shop_categories      : select_all（ログイン済み）、insert / update / delete _site_admin
--   shop_products        : select_active_or_site_admin、insert / update / delete _site_admin
--   shop_product_images  : select_all（ログイン済み）、insert / update / delete _site_admin
--   shop_product_links   : select_all（ログイン済み）、insert / update / delete _site_admin
-- =====================================================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. 本番に無いポリシーを削除
-- ------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('shop_categories', 'shop_products', 'shop_product_images', 'shop_product_links')
      AND policyname NOT IN (
        'shop_categories_select_all',
        'shop_categories_insert_site_admin',
        'shop_categories_update_site_admin',
        'shop_categories_delete_site_admin',
        'shop_products_select_active_or_site_admin',
        'shop_products_insert_site_admin',
        'shop_products_update_site_admin',
        'shop_products_delete_site_admin',
        'shop_product_images_select_all',
        'shop_product_images_insert_site_admin',
        'shop_product_images_update_site_admin',
        'shop_product_images_delete_site_admin',
        'shop_product_links_select_all',
        'shop_product_links_insert_site_admin',
        'shop_product_links_update_site_admin',
        'shop_product_links_delete_site_admin'
      )
  LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', r.policyname, r.tablename);
    RAISE NOTICE 'ショップの旧ポリシーを削除しました: %.%', r.tablename, r.policyname;
  END LOOP;
END $$;

-- ------------------------------------------------------------
-- 2. 本番にあるポリシーのうち、無いものを作る
-- ------------------------------------------------------------
DO $$
DECLARE
  t TEXT;
BEGIN
  -- 閲覧: カテゴリ・画像・リンクはログイン済みなら読める
  FOREACH t IN ARRAY ARRAY['shop_categories', 'shop_product_images', 'shop_product_links'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = t AND policyname = t || '_select_all'
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR SELECT USING (auth.uid() IS NOT NULL)',
        t || '_select_all', t
      );
    END IF;
  END LOOP;

  -- 閲覧: 商品は公開中のものだけ（サイト管理者は非公開も読める）
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'shop_products'
      AND policyname = 'shop_products_select_active_or_site_admin'
  ) THEN
    CREATE POLICY "shop_products_select_active_or_site_admin" ON public.shop_products
      FOR SELECT TO authenticated
      USING (is_active = true OR public.is_site_admin());
  END IF;

  -- 書き込み: 4 テーブルともサイト管理者のみ
  FOREACH t IN ARRAY ARRAY['shop_categories', 'shop_products', 'shop_product_images', 'shop_product_links'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = t AND policyname = t || '_insert_site_admin'
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (public.is_site_admin())',
        t || '_insert_site_admin', t
      );
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = t AND policyname = t || '_update_site_admin'
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (public.is_site_admin()) WITH CHECK (public.is_site_admin())',
        t || '_update_site_admin', t
      );
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = t AND policyname = t || '_delete_site_admin'
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (public.is_site_admin())',
        t || '_delete_site_admin', t
      );
    END IF;
  END LOOP;
END $$;

COMMIT;
