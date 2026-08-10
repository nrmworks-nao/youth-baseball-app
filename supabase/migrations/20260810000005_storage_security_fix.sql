-- Storage セキュリティ修正
-- 背景: 本番の albums / scorebooks バケットに broad な旧ポリシー
-- （認証済みなら誰でも閲覧/アップロード可）が残存しており、
-- チームスコープのテナント分離が効いていない。
-- 本マイグレーションで:
--   1. 旧 broad ポリシーを削除
--   2. avatars バケットを作成（選手顔写真の新規保存先、private）
--   3. albums / avatars / scorebooks にチームスコープの SELECT / INSERT ポリシーを適用
-- ※ post-images / team-assets 系のポリシーは公開継続のため変更しない
-- ※ バケットの private 化は 20260810000006 で別途手動適用する（末尾コメント参照）

-- ============================================================
-- 1. 本番に残存する旧 broad ポリシーを削除
-- ============================================================
DROP POLICY IF EXISTS "Authenticated users can view album photos" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can upload album photos" ON storage.objects;
DROP POLICY IF EXISTS "Users can delete album photos" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can view scorebook images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can upload scorebook images" ON storage.objects;
DROP POLICY IF EXISTS "Users can delete scorebook images" ON storage.objects;

-- ============================================================
-- 2. avatars バケット作成（選手顔写真の新規保存先）
--    パス構成: {teamId}/{playerId}.{ext}
--    ※ public フラグの変更は 20260810000006 で行うため、既存バケットには触れない
-- ============================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('avatars', 'avatars', false, 10485760)
ON CONFLICT (id) DO NOTHING;

-- ============================================================
-- 3. チームスコープ SELECT / INSERT ポリシー
--    パスの1階層目（{teamId}/...）を (split_part(name, '/', 1))::uuid で
--    直接抽出してテナント分離する。
--    ※ storage スキーマへの関数作成権限がないため、ヘルパー関数は使わない
-- ============================================================

-- ----------------------------------------------------------
-- albums: チームメンバーのみ read / upload
-- ----------------------------------------------------------
DROP POLICY IF EXISTS "albums: team members can read" ON storage.objects;

CREATE POLICY "albums: team members can read"
  ON storage.objects FOR SELECT
  USING (
    bucket_id = 'albums'
    AND EXISTS (
      SELECT 1 FROM public.team_members
      WHERE team_members.team_id = (split_part(name, '/', 1))::uuid
        AND team_members.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "albums: team members can upload" ON storage.objects;

CREATE POLICY "albums: team members can upload"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'albums'
    AND EXISTS (
      SELECT 1 FROM public.team_members
      WHERE team_members.team_id = (split_part(name, '/', 1))::uuid
        AND team_members.user_id = auth.uid()
    )
  );

-- ----------------------------------------------------------
-- avatars: チームメンバーのみ read / upload
-- ----------------------------------------------------------
DROP POLICY IF EXISTS "avatars: team members can read" ON storage.objects;

CREATE POLICY "avatars: team members can read"
  ON storage.objects FOR SELECT
  USING (
    bucket_id = 'avatars'
    AND EXISTS (
      SELECT 1 FROM public.team_members
      WHERE team_members.team_id = (split_part(name, '/', 1))::uuid
        AND team_members.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "avatars: team members can upload" ON storage.objects;

CREATE POLICY "avatars: team members can upload"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'avatars'
    AND EXISTS (
      SELECT 1 FROM public.team_members
      WHERE team_members.team_id = (split_part(name, '/', 1))::uuid
        AND team_members.user_id = auth.uid()
    )
  );

-- ----------------------------------------------------------
-- scorebooks: 20260502000001_fix_scorebooks_storage_policy.sql の最新版を適用
--   read: 在籍中（is_active = TRUE）のチームメンバーのみ
--   upload: 在籍中の director / coach のみ
-- ----------------------------------------------------------
DROP POLICY IF EXISTS "scorebooks: team members can read" ON storage.objects;

CREATE POLICY "scorebooks: team members can read"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'scorebooks'
    AND EXISTS (
      SELECT 1 FROM public.team_members
      WHERE team_members.team_id = (split_part(name, '/', 1))::uuid
        AND team_members.user_id = auth.uid()
        AND team_members.is_active = TRUE
    )
  );

DROP POLICY IF EXISTS "scorebooks: team members can upload" ON storage.objects;
DROP POLICY IF EXISTS "scorebooks: director or coach can upload" ON storage.objects;

CREATE POLICY "scorebooks: director or coach can upload"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'scorebooks'
    AND EXISTS (
      SELECT 1 FROM public.team_members
      WHERE team_members.team_id = (split_part(name, '/', 1))::uuid
        AND team_members.user_id = auth.uid()
        AND team_members.is_active = TRUE
        AND team_members.permission_group IN ('director', 'coach')
    )
  );

-- ============================================================
-- 4. バケット private 化（このマイグレーションでは実行しない）
-- ============================================================
-- ⚠️ 以下の UPDATE は 20260810000006_storage_buckets_private.sql に分離してある。
--    署名URL対応のアプリコード（本マイグレーションと同時期の変更）が本番デプロイ
--    された後に、Supabase SQL Editor で 20260810000006 を手動適用すること。
--    デプロイ前に適用すると全画像が表示されなくなる。
--
-- UPDATE storage.buckets SET public = false WHERE id IN ('albums', 'avatars', 'scorebooks');
