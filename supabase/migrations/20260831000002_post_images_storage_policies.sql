-- post-images バケットの storage.objects ポリシーを新設する
--
-- 背景:
--   post-images バケット（連絡投稿の添付画像）は本番に存在する（public = true。
--   公開URLでの閲覧は RLS を通らない）が、storage.objects に対するポリシーが
--   1本も存在せず、連絡作成画面での画像アップロードが常に
--   「new row violates row-level security policy」で失敗していた
--   （20260330000005b は albums / avatars / scorebooks のみ定義しており、
--   post-images はバケット作成もポリシーも一度も定義されていなかった）。
--
-- パス構成: posts/{teamId}/{timestamp}_{random}.{ext}
--   既存アップロードコード（posts/create・posts/[postId]/edit）の構成に合わせる。
--   他バケット（{teamId}/... 先頭）と異なり teamId は第2セグメント。
--
-- 方針:
--   INSERT: 在籍中（is_active = TRUE）かつ投稿権限のあるロール
--           （director / vice_president / coach / publicity / is_admin。
--           posts テーブルの posts_insert ポリシーと同一集合）。
--           public バケットのため、投稿機能を持たないロール（parent 等）が
--           Storage API 直叩きで任意ファイルを公開URLに設置できないようにする
--   SELECT: 在籍中のチームメンバー（storage API 経由の list / download 用。
--           公開URL閲覧は public バケットのため RLS 対象外）
--   DELETE: アップロード者本人（owner）、または在籍中の director / is_admin
--           （投稿削除時の添付画像掃除で使用。posts_delete ポリシーと整合）
--   ※ teamId の照合は uuid キャストではなく text 比較で行う
--     （posts/ 以外のパス形式のオブジェクトが同居しても ::uuid キャストエラーで
--     クエリ全体が失敗しないようにするため。avatars ポリシーの player_id 照合と同じ手法）
--
-- 適用手順（本番）: Supabase SQL Editor または Management API で本ファイルをそのまま実行する（冪等）。

-- バケット作成（本番には存在するが、ローカル/新環境向けに冪等作成。public は既存設定を変更しない）
INSERT INTO storage.buckets (id, name, public)
VALUES ('post-images', 'post-images', true)
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------
-- SELECT: 在籍中のチームメンバー
-- ----------------------------------------------------------
DROP POLICY IF EXISTS "post-images: team members can read" ON storage.objects;

CREATE POLICY "post-images: team members can read"
  ON storage.objects FOR SELECT
  USING (
    bucket_id = 'post-images'
    AND split_part(name, '/', 1) = 'posts'
    AND EXISTS (
      SELECT 1 FROM public.team_members
      WHERE team_members.team_id::text = split_part(name, '/', 2)
        AND team_members.user_id = auth.uid()
        AND team_members.is_active = TRUE
    )
  );

-- ----------------------------------------------------------
-- INSERT: 在籍中かつ投稿権限のあるロール（posts_insert と同一集合）
-- ----------------------------------------------------------
DROP POLICY IF EXISTS "post-images: team members can upload" ON storage.objects;
DROP POLICY IF EXISTS "post-images: posters can upload" ON storage.objects;

CREATE POLICY "post-images: posters can upload"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'post-images'
    AND split_part(name, '/', 1) = 'posts'
    AND EXISTS (
      SELECT 1 FROM public.team_members
      WHERE team_members.team_id::text = split_part(name, '/', 2)
        AND team_members.user_id = auth.uid()
        AND team_members.is_active = TRUE
        AND (
          team_members.permission_group IN ('director', 'vice_president', 'coach', 'publicity')
          OR team_members.is_admin = TRUE
        )
    )
  );

-- ----------------------------------------------------------
-- DELETE: アップロード者本人 or 在籍中の director / is_admin
-- ----------------------------------------------------------
DROP POLICY IF EXISTS "post-images: owner or admin can delete" ON storage.objects;

CREATE POLICY "post-images: owner or admin can delete"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'post-images'
    AND (
      owner = auth.uid()
      OR (
        split_part(name, '/', 1) = 'posts'
        AND EXISTS (
          SELECT 1 FROM public.team_members
          WHERE team_members.team_id::text = split_part(name, '/', 2)
            AND team_members.user_id = auth.uid()
            AND team_members.is_active = TRUE
            AND (
              team_members.permission_group = 'director'
              OR team_members.is_admin = TRUE
            )
        )
      )
    )
  );
