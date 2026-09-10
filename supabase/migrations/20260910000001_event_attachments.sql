-- ============================================================
-- イベント添付画像（event_attachments テーブル + event-attachments バケット）
--
-- 目的:
--   カレンダーのイベントに画像（会場の地図・大会要項・持ち物の写真など）を
--   複数枚添付できるようにする。イベント詳細画面でサムネイル表示し、
--   編集モーダルから追加・削除する。
--
-- テーブル設計: game_scorebook_images（20260330000003）と同じ構成
--   （event_id / team_id / image_url / sort_order / uploaded_by）。
--   イベント削除時は ON DELETE CASCADE で行が消える
--   （Storage 上のファイルはアプリ側 deleteEvent がベストエフォートで削除する）。
--
-- RLS 方針:
--   SELECT: 在籍中（is_active = TRUE）のチームメンバー
--   INSERT / DELETE: 在籍中かつイベント編集権限のあるロール
--     （director / captain / vice_president / coach / is_admin。
--       events_update（20260501000001）および UI の canCreateEvents と同一集合）
--   INSERT はなりすまし防止のため uploaded_by = auth.uid() を要求し、
--   event_id と team_id の整合性（同一チームのイベントであること）も検証する。
--
-- Storage 方針:
--   バケット event-attachments は post-images と同じく public = true
--   （公開URLでの閲覧は RLS を通らないため、アプリ側で EXIF を除去してからアップロードする）。
--   パス構成: {teamId}/{eventId}/{random}.{ext}（avatars / scorebooks と同じく teamId が先頭）
--   INSERT: 在籍中かつイベント編集権限のあるロール（上記と同一集合）
--   SELECT: 在籍中のチームメンバー（storage API 経由の list / download 用）
--   DELETE: アップロード者本人（owner）、または在籍中のイベント編集権限のあるロール
--   ※ teamId の照合は post-images と同じく text 比較で行う（::uuid キャストエラー回避）
--
-- 適用手順（本番）: Supabase SQL Editor または Management API で本ファイルをそのまま実行する（冪等）。
-- ============================================================

BEGIN;

-- ----------------------------------------------------------
-- テーブル
-- ----------------------------------------------------------
CREATE TABLE IF NOT EXISTS event_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  team_id UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  image_url TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  uploaded_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_event_attachments_event_id ON event_attachments(event_id);

ALTER TABLE event_attachments ENABLE ROW LEVEL SECURITY;

-- SELECT: 在籍中のチームメンバー
DROP POLICY IF EXISTS "event_attachments_select_team" ON event_attachments;
CREATE POLICY "event_attachments_select_team" ON event_attachments
  FOR SELECT TO authenticated
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
    )
  );

-- INSERT: 在籍中かつイベント編集権限のあるロール（events_update と同一集合）
--   uploaded_by は本人に限定し、event_id が同じチームのイベントであることも検証する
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
          permission_group IN ('director', 'captain', 'vice_president', 'coach')
          OR is_admin = true
        )
    )
    AND EXISTS (
      SELECT 1 FROM events
      WHERE events.id = event_attachments.event_id
        AND events.team_id = event_attachments.team_id
    )
  );

-- DELETE: 在籍中かつイベント編集権限のあるロール（events_update と同一集合）
DROP POLICY IF EXISTS "event_attachments_delete" ON event_attachments;
CREATE POLICY "event_attachments_delete" ON event_attachments
  FOR DELETE TO authenticated
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND (
          permission_group IN ('director', 'captain', 'vice_president', 'coach')
          OR is_admin = true
        )
    )
  );

-- ----------------------------------------------------------
-- Storage バケット（public。post-images と同じ運用）
-- ----------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES ('event-attachments', 'event-attachments', true)
ON CONFLICT (id) DO NOTHING;

-- SELECT: 在籍中のチームメンバー（パス先頭セグメントの teamId で判定）
DROP POLICY IF EXISTS "event-attachments: team members can read" ON storage.objects;
CREATE POLICY "event-attachments: team members can read"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'event-attachments'
    AND EXISTS (
      SELECT 1 FROM public.team_members
      WHERE team_members.team_id::text = split_part(name, '/', 1)
        AND team_members.user_id = auth.uid()
        AND team_members.is_active = TRUE
    )
  );

-- INSERT: 在籍中かつイベント編集権限のあるロール
DROP POLICY IF EXISTS "event-attachments: event editors can upload" ON storage.objects;
CREATE POLICY "event-attachments: event editors can upload"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'event-attachments'
    AND EXISTS (
      SELECT 1 FROM public.team_members
      WHERE team_members.team_id::text = split_part(name, '/', 1)
        AND team_members.user_id = auth.uid()
        AND team_members.is_active = TRUE
        AND (
          team_members.permission_group IN ('director', 'captain', 'vice_president', 'coach')
          OR team_members.is_admin = TRUE
        )
    )
  );

-- DELETE: アップロード者本人 or 在籍中かつイベント編集権限のあるロール
DROP POLICY IF EXISTS "event-attachments: owner or event editors can delete" ON storage.objects;
CREATE POLICY "event-attachments: owner or event editors can delete"
  ON storage.objects FOR DELETE
  TO authenticated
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
            team_members.permission_group IN ('director', 'captain', 'vice_president', 'coach')
            OR team_members.is_admin = TRUE
          )
      )
    )
  );

COMMIT;
