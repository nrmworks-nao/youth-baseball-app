-- ============================================================
-- photo_reports の RLS 強化（適用済み環境向け fix）
--
-- 20260810000002_photo_reports.sql が既に適用された環境に対して
-- 以下を反映する（本体マイグレーションにも同内容を反映済み。
-- どちらも冪等なので新規環境で二重実行されても安全）:
--
-- 1. INSERT ポリシー: photo_id と team_id の整合性検証を追加
--    （複数チーム所属ユーザーが他チームの写真UUIDを使って
--      team_id を偽った報告を挿入できる問題の修正）
-- 2. UPDATE ポリシー: USING と同一条件の WITH CHECK を明示
-- 3. reason に長さ上限 CHECK 制約（500文字）を追加
-- ============================================================

-- 1. INSERT ポリシー再作成（photo↔team 整合性検証を追加）
DROP POLICY IF EXISTS "photo_reports_insert_member" ON photo_reports;
CREATE POLICY "photo_reports_insert_member" ON photo_reports
  FOR INSERT WITH CHECK (
    reported_by = auth.uid()
    AND EXISTS (
      SELECT 1 FROM team_members
      WHERE team_members.team_id = photo_reports.team_id
        AND team_members.user_id = auth.uid()
        AND team_members.is_active = true
    )
    AND EXISTS (
      SELECT 1 FROM album_photos
      WHERE album_photos.id = photo_reports.photo_id
        AND album_photos.team_id = photo_reports.team_id
    )
  );

-- 2. UPDATE ポリシー再作成（WITH CHECK を明示）
DROP POLICY IF EXISTS "photo_reports_update_admin" ON photo_reports;
CREATE POLICY "photo_reports_update_admin" ON photo_reports
  FOR UPDATE USING (
    EXISTS (
      SELECT 1 FROM team_members
      WHERE team_members.team_id = photo_reports.team_id
        AND team_members.user_id = auth.uid()
        AND team_members.is_active = true
        AND (team_members.permission_group = 'director' OR team_members.is_admin = true)
    )
  ) WITH CHECK (
    EXISTS (
      SELECT 1 FROM team_members
      WHERE team_members.team_id = photo_reports.team_id
        AND team_members.user_id = auth.uid()
        AND team_members.is_active = true
        AND (team_members.permission_group = 'director' OR team_members.is_admin = true)
    )
  );

-- 3. reason の長さ上限 CHECK 制約（存在しない場合のみ追加）
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'photo_reports_reason_length'
      AND conrelid = 'photo_reports'::regclass
  ) THEN
    ALTER TABLE photo_reports
      ADD CONSTRAINT photo_reports_reason_length CHECK (char_length(reason) <= 500);
  END IF;
END $$;
