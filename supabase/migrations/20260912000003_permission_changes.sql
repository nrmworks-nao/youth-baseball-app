-- =====================================================================================
-- イベント・連絡の権限変更（2026-09-12）
--
--   1) イベント登録・編集・削除: 一般保護者（parent）以外の全ロール + サイト管理者
--        変更前: director / vice_president / coach / is_admin
--        変更後: director / president / vice_president / captain / coach / treasurer / publicity / is_admin
--      イベント添付（event_attachments テーブル・event-attachments バケット）の INSERT / DELETE も
--      同じ集合に揃える（イベントを作れるロールが添付だけ RLS で弾かれないようにする）。
--
--   2) 連絡投稿: 在籍中のチームメンバー全員（parent を含む）
--        変更前: director / vice_president / coach / publicity / is_admin
--        変更後: 在籍中（is_active = true）の全メンバー
--      post-images バケットの INSERT も同じ集合に揃える（画像付き投稿が RLS で弾かれないようにする）。
--      posts_update / posts_delete（投稿者本人 or director / is_admin）は変更しない。
--
--   UI 側: usePermission.canCreateEvents / roles.ts の canPostRole と条件を一致させている。
--   適用手順（本番）: Supabase SQL Editor で本ファイルをそのまま実行する（冪等）。
-- =====================================================================================

-- ------------------------------------------------------------------
-- 1) イベント: parent 以外の全ロール + is_admin
-- ------------------------------------------------------------------
DROP POLICY IF EXISTS "events_insert" ON events;
CREATE POLICY "events_insert" ON events FOR INSERT WITH CHECK (
  team_id IN (
    SELECT team_id FROM team_members
    WHERE user_id = auth.uid()
      AND is_active = true
      AND (
        permission_group IN ('director', 'president', 'vice_president', 'captain', 'coach', 'treasurer', 'publicity')
        OR is_admin = true
      )
  )
);

DROP POLICY IF EXISTS "events_update" ON events;
CREATE POLICY "events_update" ON events FOR UPDATE
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (
          permission_group IN ('director', 'president', 'vice_president', 'captain', 'coach', 'treasurer', 'publicity')
          OR is_admin = true
        )
    )
  )
  WITH CHECK (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (
          permission_group IN ('director', 'president', 'vice_president', 'captain', 'coach', 'treasurer', 'publicity')
          OR is_admin = true
        )
    )
  );

DROP POLICY IF EXISTS "events_delete" ON events;
CREATE POLICY "events_delete" ON events FOR DELETE USING (
  team_id IN (
    SELECT team_id FROM team_members
    WHERE user_id = auth.uid()
      AND is_active = true
      AND (
        permission_group IN ('director', 'president', 'vice_president', 'captain', 'coach', 'treasurer', 'publicity')
        OR is_admin = true
      )
  )
);

-- イベント添付（テーブル）: 20260910000001 の集合（director / captain / vice_president / coach）を events と同じ集合に拡大
DROP POLICY IF EXISTS "event_attachments_insert" ON event_attachments;
CREATE POLICY "event_attachments_insert" ON event_attachments
  FOR INSERT TO authenticated
  WITH CHECK (
    uploaded_by = auth.uid()
    AND team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (
          permission_group IN ('director', 'president', 'vice_president', 'captain', 'coach', 'treasurer', 'publicity')
          OR is_admin = true
        )
    )
    AND EXISTS (
      SELECT 1 FROM events
      WHERE events.id = event_attachments.event_id
        AND events.team_id = event_attachments.team_id
    )
  );

DROP POLICY IF EXISTS "event_attachments_delete" ON event_attachments;
CREATE POLICY "event_attachments_delete" ON event_attachments
  FOR DELETE TO authenticated
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (
          permission_group IN ('director', 'president', 'vice_president', 'captain', 'coach', 'treasurer', 'publicity')
          OR is_admin = true
        )
    )
  );

-- イベント添付（Storage）: パスは {teamId}/... 先頭
DROP POLICY IF EXISTS "event-attachments: event editors can upload" ON storage.objects;
CREATE POLICY "event-attachments: event editors can upload"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'event-attachments'
    AND EXISTS (
      SELECT 1 FROM public.team_members
      WHERE team_members.team_id::text = split_part(name, '/', 1)
        AND team_members.user_id = auth.uid()
        AND team_members.is_active = TRUE
        AND (
          team_members.permission_group IN ('director', 'president', 'vice_president', 'captain', 'coach', 'treasurer', 'publicity')
          OR team_members.is_admin = TRUE
        )
    )
  );

DROP POLICY IF EXISTS "event-attachments: owner or event editors can delete" ON storage.objects;
CREATE POLICY "event-attachments: owner or event editors can delete"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'event-attachments'
    AND (
      owner = auth.uid()
      OR EXISTS (
        SELECT 1 FROM public.team_members
        WHERE team_members.team_id::text = split_part(name, '/', 1)
          AND team_members.user_id = auth.uid()
          AND team_members.is_active = TRUE
          AND (
            team_members.permission_group IN ('director', 'president', 'vice_president', 'captain', 'coach', 'treasurer', 'publicity')
            OR team_members.is_admin = TRUE
          )
      )
    )
  );

-- ------------------------------------------------------------------
-- 2) 連絡: 在籍中の全メンバー（parent を含む）
-- ------------------------------------------------------------------
DROP POLICY IF EXISTS "posts_insert" ON posts;
CREATE POLICY "posts_insert" ON posts FOR INSERT WITH CHECK (
  team_id IN (
    SELECT team_id FROM team_members
    WHERE user_id = auth.uid()
      AND is_active = true
  )
);

-- 連絡の添付画像（Storage）: パスは posts/{teamId}/... （20260831000002 と同じ構成）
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
    )
  );
