-- Storage セキュリティ修正
-- 背景: 本番の albums / scorebooks バケットに broad な旧ポリシー
-- （認証済みなら誰でも閲覧/アップロード可）が残存しており、
-- チームスコープのテナント分離が効いていない。
-- 本マイグレーションで:
--   1. 旧 broad ポリシーを削除
--   2. avatars バケットを作成（選手顔写真の新規保存先、private）
--   3. albums / avatars / scorebooks にチームスコープの SELECT / INSERT / UPDATE ポリシーを適用
-- ※ post-images / team-assets 系のポリシーは公開継続のため変更しない
-- ※ バケットの private 化は 20260810000006 で別途手動適用する（末尾コメント参照）
--
-- is_active 条件の方針:
--   - albums の SELECT / INSERT、avatars の SELECT には
--     team_members.is_active = TRUE を課す（退団済み保護者の閲覧・署名解決を遮断）
--   - avatars の INSERT / UPDATE には is_active を課さない。
--     理由: 招待フロー（src/app/(auth)/invite/[code]/page.tsx → /api/teams/join）では、
--     承認制チーム（teams.require_approval = TRUE）の場合に team_members が
--     is_active = FALSE（承認待ち）で作成され、その直後にクライアントサイドで
--     uploadPlayerPhoto が選手写真を avatars にアップロードする。
--     ここに is_active = TRUE を課すと承認待ちメンバーの写真登録が RLS で失敗する。
--     閲覧（SELECT）は is_active = TRUE で遮断済みのため、書き込みのみの緩和で
--     子供の写真の漏洩リスクは増えない。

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
-- albums: 在籍中（is_active = TRUE）のチームメンバーのみ read / upload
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
        AND team_members.is_active = TRUE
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
        AND team_members.is_active = TRUE
    )
  );

-- ----------------------------------------------------------
-- avatars:
--   read   … 在籍中（is_active = TRUE）のチームメンバーのみ
--   upload / update … チームメンバー（is_active 条件なし）
--   ※ INSERT / UPDATE に is_active を課さない理由はファイル冒頭コメント参照
--     （承認待ちメンバー is_active = FALSE が招待フローで選手写真をアップロードするため）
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
        AND team_members.is_active = TRUE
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

-- uploadPlayerPhoto は固定パス {teamId}/{playerId}.{ext} への upsert のため、
-- 2回目以降の写真差し替えは UPDATE として実行される。UPDATE ポリシーがないと
-- RLS で差し替えが失敗するため、INSERT と同一条件で明示的に許可する。
DROP POLICY IF EXISTS "avatars: team members can update" ON storage.objects;

CREATE POLICY "avatars: team members can update"
  ON storage.objects FOR UPDATE
  USING (
    bucket_id = 'avatars'
    AND EXISTS (
      SELECT 1 FROM public.team_members
      WHERE team_members.team_id = (split_part(name, '/', 1))::uuid
        AND team_members.user_id = auth.uid()
    )
  )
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
--    本番適用の完全な手順は 20260810000006 冒頭のコメントを参照。
--
-- UPDATE storage.buckets SET public = false WHERE id IN ('albums', 'avatars', 'scorebooks');

-- ============================================================
-- 5. 残課題（TODO）
-- ============================================================
-- TODO: 既存の選手顔写真は public バケット team-assets/{teamId}/players/* に
--       残っている。scripts/migrate-player-photos.mjs で avatars バケットへ移設し、
--       表示確認後に --delete フラグで元ファイルを削除すること。
--       実施までの間、既存の子供の顔写真は未認証で取得可能な状態が継続する。
-- TODO: post-images バケット（連絡投稿の画像。子供が写る可能性がある）の
--       private 化は別途検討する。
