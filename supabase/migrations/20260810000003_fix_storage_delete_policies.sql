-- ============================================================
-- Storage DELETE ポリシーの旧ロール名（team_admin）を修正
--
-- 20260330000005b_storage_buckets.sql の DELETE ポリシーが
-- permission_group IN ('team_admin', 'publicity') のままで、
-- 'team_admin' は現行8ロール（director / president / vice_president /
-- captain / coach / treasurer / publicity / parent）に存在しない。
-- ロール名修正マイグレーション（20260402000001 / 20260403000001）は
-- テーブル RLS のみ修正し storage.objects を修正していなかったため、
-- 管理者による Storage 上の実ファイル削除が常に RLS で拒否されていた
-- （supabase-js の storage.remove() は RLS 拒否をエラーなしでスキップ
-- するため、DB レコードだけ消えて実ファイルが残存するバグの原因）。
--
-- 各バケットの権限は対応するテーブル側 RLS と整合させる:
--   albums     → album_photos_delete            : director / publicity / is_admin
--   avatars    → players_update_admin_manager_parent（スタッフ枠）
--                                                : director / coach / vice_president / is_admin
--   scorebooks → game_scorebook_images_delete   : director / coach / is_admin
-- いずれも owner（アップロード者本人）は引き続き削除可能。
-- ============================================================

-- ----------------------------------------------------------
-- albums
-- ----------------------------------------------------------
DROP POLICY IF EXISTS "albums: owner or admin/publicity can delete" ON storage.objects;

CREATE POLICY "albums: owner or admin/publicity can delete"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'albums'
    AND (
      owner = auth.uid()
      OR EXISTS (
        SELECT 1 FROM public.team_members
        WHERE team_members.team_id = (split_part(name, '/', 1))::uuid
          AND team_members.user_id = auth.uid()
          AND (
            team_members.permission_group IN ('director', 'publicity')
            OR team_members.is_admin = true
          )
      )
    )
  );

-- ----------------------------------------------------------
-- avatars
-- ----------------------------------------------------------
DROP POLICY IF EXISTS "avatars: owner or admin/publicity can delete" ON storage.objects;

CREATE POLICY "avatars: owner or admin/publicity can delete"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'avatars'
    AND (
      owner = auth.uid()
      OR EXISTS (
        SELECT 1 FROM public.team_members
        WHERE team_members.team_id = (split_part(name, '/', 1))::uuid
          AND team_members.user_id = auth.uid()
          AND (
            team_members.permission_group IN ('director', 'coach', 'vice_president')
            OR team_members.is_admin = true
          )
      )
    )
  );

-- ----------------------------------------------------------
-- scorebooks
-- ----------------------------------------------------------
DROP POLICY IF EXISTS "scorebooks: owner or admin/publicity can delete" ON storage.objects;

CREATE POLICY "scorebooks: owner or admin/publicity can delete"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'scorebooks'
    AND (
      owner = auth.uid()
      OR EXISTS (
        SELECT 1 FROM public.team_members
        WHERE team_members.team_id = (split_part(name, '/', 1))::uuid
          AND team_members.user_id = auth.uid()
          AND (
            team_members.permission_group IN ('director', 'coach')
            OR team_members.is_admin = true
          )
      )
    )
  );
