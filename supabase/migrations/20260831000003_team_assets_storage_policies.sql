-- team-assets バケットの storage.objects ポリシーを整備する
--
-- 背景:
--   本番には team-assets を参照するポリシーが1本も存在せず、設定画面からの
--   チームロゴ・バナーのアップロードが常に RLS 違反で失敗していた
--   （20260331000008 でローカル向けに定義した SELECT / INSERT / DELETE は本番未適用。
--   さらにその定義は「認証済みなら誰でも書き込み可」でチーム跨ぎも防げない緩さだった）。
--
-- パス構成: {teamId}/logo.{ext}・{teamId}/banner.{ext}（teamId は第1セグメント）。
--   アップロードは remove() + upload(upsert: true) のため INSERT / UPDATE / DELETE の
--   3ポリシーが必要（UPDATE がないと2回目以降の差し替えが upsert の UPDATE で拒否される。
--   20260810000005 の avatars と同じ論点）。
--
-- 方針:
--   INSERT / UPDATE / DELETE: 在籍中（is_active = TRUE)の director または is_admin
--   SELECT: 意図的に作成しない。public バケットのため公開URL閲覧は RLS を通らず、
--     ポリシーがなくても表示には支障がない。開放的な SELECT ポリシーを作ると
--     storage API 経由の list で、移設待ちの旧選手顔写真
--     （team-assets/{teamId}/players/*、子供の写真）のファイル名が列挙可能になるため作らない。
--   ※ 20260331000008 のローカル向け緩ポリシー3本は本ファイルで DROP する
--     （本番には存在しないため DROP IF EXISTS は no-op）。
--   ※ teamId の照合は uuid キャストではなく text 比較で行う
--     （players/ 配下など別形式のパスが同居しても ::uuid キャストエラーにならないように。
--     post-images ポリシー（20260831000002）と同じ手法）
--
-- 適用手順（本番）: Supabase SQL Editor または Management API で本ファイルをそのまま実行する（冪等）。

-- バケット作成（本番には存在するが、ローカル/新環境向けに冪等作成。public は既存設定を変更しない）
INSERT INTO storage.buckets (id, name, public)
VALUES ('team-assets', 'team-assets', true)
ON CONFLICT (id) DO NOTHING;

-- 20260331000008 のローカル向け緩ポリシーを撤去（認証済み全員が書き込み可・チーム跨ぎ可だった）
DROP POLICY IF EXISTS "Team assets are publicly accessible" ON storage.objects;
DROP POLICY IF EXISTS "Team admins can upload team assets" ON storage.objects;
DROP POLICY IF EXISTS "Team admins can delete team assets" ON storage.objects;

-- ----------------------------------------------------------
-- INSERT: 在籍中の director / is_admin
-- ----------------------------------------------------------
DROP POLICY IF EXISTS "team-assets: admins can upload" ON storage.objects;

CREATE POLICY "team-assets: admins can upload"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'team-assets'
    AND EXISTS (
      SELECT 1 FROM public.team_members
      WHERE team_members.team_id::text = split_part(name, '/', 1)
        AND team_members.user_id = auth.uid()
        AND team_members.is_active = TRUE
        AND (
          team_members.permission_group = 'director'
          OR team_members.is_admin = TRUE
        )
    )
  );

-- ----------------------------------------------------------
-- UPDATE: 在籍中の director / is_admin（upsert による差し替え用）
-- ----------------------------------------------------------
DROP POLICY IF EXISTS "team-assets: admins can update" ON storage.objects;

CREATE POLICY "team-assets: admins can update"
  ON storage.objects FOR UPDATE
  USING (
    bucket_id = 'team-assets'
    AND EXISTS (
      SELECT 1 FROM public.team_members
      WHERE team_members.team_id::text = split_part(name, '/', 1)
        AND team_members.user_id = auth.uid()
        AND team_members.is_active = TRUE
        AND (
          team_members.permission_group = 'director'
          OR team_members.is_admin = TRUE
        )
    )
  )
  WITH CHECK (
    bucket_id = 'team-assets'
    AND EXISTS (
      SELECT 1 FROM public.team_members
      WHERE team_members.team_id::text = split_part(name, '/', 1)
        AND team_members.user_id = auth.uid()
        AND team_members.is_active = TRUE
        AND (
          team_members.permission_group = 'director'
          OR team_members.is_admin = TRUE
        )
    )
  );

-- ----------------------------------------------------------
-- DELETE: 在籍中の director / is_admin（差し替え前の旧ファイル削除用）
-- ----------------------------------------------------------
DROP POLICY IF EXISTS "team-assets: admins can delete" ON storage.objects;

CREATE POLICY "team-assets: admins can delete"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'team-assets'
    AND EXISTS (
      SELECT 1 FROM public.team_members
      WHERE team_members.team_id::text = split_part(name, '/', 1)
        AND team_members.user_id = auth.uid()
        AND team_members.is_active = TRUE
        AND (
          team_members.permission_group = 'director'
          OR team_members.is_admin = TRUE
        )
    )
  );
