-- team-assets ポリシーの修正: SELECT ポリシー追加（400 エラーの根本原因）と shop/ パス対応
--
-- 背景1（チームロゴ・バナーのアップロード 400 エラーの根本原因）:
--   20260831000003 は SELECT ポリシーを意図的に作成しなかったが、PostgreSQL の RLS では
--   INSERT ... RETURNING の返却行に SELECT ポリシーも適用される。storage-api は
--   オブジェクト作成時に RETURNING を使うため、SELECT ポリシーが1本もない team-assets への
--   アップロードは INSERT ポリシーを満たしていても 42501（storage API では 400）で失敗していた
--   （本番で再現確認済み: RETURNING なしの INSERT は成功、RETURNING 付きは失敗。
--   SELECT ポリシーを持つ avatars は同条件で成功）。
--
-- 背景2（shop/ パス）:
--   team-assets にはチームブランディング（{teamId}/logo.* 等）のほかに
--   ショップ商品画像（shop/{productId}/...、queries/shop.ts の uploadProductImage）が
--   同居している。20260831000003 の「第1セグメント = teamId」前提のポリシーでは
--   shop/ パスへの書き込みが常に拒否されるため、branch を追加する。
--
-- 方針:
--   全コマンド共通の2枝:
--     (a) {teamId}/... : 在籍中（is_active）の director / is_admin（20260831000003 と同じ）
--     (b) shop/...     : 在籍中の is_admin
--         （shop_products の INSERT/UPDATE ポリシーは is_admin のみ。それに is_active を
--         追加した集合。商品画像の操作主体を商品レコードの操作主体と一致させる）
--   SELECT はこの2枝の主体（アップロード担当者）のみに限定する。public バケットのため
--   公開URL閲覧は引き続き RLS 対象外で、開放 SELECT による移設待ち旧選手顔写真
--   （{teamId}/players/*）の第三者列挙は従来どおり防ぐ。
--
-- 適用手順（本番）: Supabase SQL Editor または Management API で本ファイルをそのまま実行する（冪等）。
--   20260831000003 の適用後に実行すること（未適用でも DROP IF EXISTS により単独で成立する）。

-- ----------------------------------------------------------
-- SELECT: アップロード担当者（storage-api の INSERT ... RETURNING と upsert・削除の
--         RETURNING が SELECT ポリシーを要求するため必須）
-- ----------------------------------------------------------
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
          AND (
            team_members.permission_group = 'director'
            OR team_members.is_admin = TRUE
          )
      )
      OR (
        split_part(name, '/', 1) = 'shop'
        AND EXISTS (
          SELECT 1 FROM public.team_members
          WHERE team_members.user_id = auth.uid()
            AND team_members.is_active = TRUE
            AND team_members.is_admin = TRUE
        )
      )
    )
  );

-- ----------------------------------------------------------
-- INSERT: ブランディング = 在籍中の director / is_admin、shop = 在籍中の is_admin
-- ----------------------------------------------------------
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
          AND (
            team_members.permission_group = 'director'
            OR team_members.is_admin = TRUE
          )
      )
      OR (
        split_part(name, '/', 1) = 'shop'
        AND EXISTS (
          SELECT 1 FROM public.team_members
          WHERE team_members.user_id = auth.uid()
            AND team_members.is_active = TRUE
            AND team_members.is_admin = TRUE
        )
      )
    )
  );

-- ----------------------------------------------------------
-- UPDATE: 同上（upsert による差し替え用）
-- ----------------------------------------------------------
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
          AND (
            team_members.permission_group = 'director'
            OR team_members.is_admin = TRUE
          )
      )
      OR (
        split_part(name, '/', 1) = 'shop'
        AND EXISTS (
          SELECT 1 FROM public.team_members
          WHERE team_members.user_id = auth.uid()
            AND team_members.is_active = TRUE
            AND team_members.is_admin = TRUE
        )
      )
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
          AND (
            team_members.permission_group = 'director'
            OR team_members.is_admin = TRUE
          )
      )
      OR (
        split_part(name, '/', 1) = 'shop'
        AND EXISTS (
          SELECT 1 FROM public.team_members
          WHERE team_members.user_id = auth.uid()
            AND team_members.is_active = TRUE
            AND team_members.is_admin = TRUE
        )
      )
    )
  );

-- ----------------------------------------------------------
-- DELETE: 同上（差し替え前の旧ファイル削除・商品画像削除用）
-- ----------------------------------------------------------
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
          AND (
            team_members.permission_group = 'director'
            OR team_members.is_admin = TRUE
          )
      )
      OR (
        split_part(name, '/', 1) = 'shop'
        AND EXISTS (
          SELECT 1 FROM public.team_members
          WHERE team_members.user_id = auth.uid()
            AND team_members.is_active = TRUE
            AND team_members.is_admin = TRUE
        )
      )
    )
  );
