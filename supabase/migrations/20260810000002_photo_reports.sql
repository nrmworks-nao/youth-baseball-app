-- ============================================================
-- F-ALB-003: 不適切写真の報告フロー
-- photo_reports テーブルを作成する。
-- 保護者がアルバム内の写真を報告し、管理者（director / is_admin）が
-- 確認して削除または却下する。
--
-- 注意: 写真が削除されると、その写真への報告は ON DELETE CASCADE で
--       自動削除される（resolved_deleted の履歴は写真とともに消える）
-- ============================================================

CREATE TABLE IF NOT EXISTS photo_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  photo_id UUID NOT NULL REFERENCES album_photos(id) ON DELETE CASCADE,
  reported_by UUID NOT NULL REFERENCES users(id),
  team_id UUID NOT NULL REFERENCES teams(id),
  reason TEXT NOT NULL CONSTRAINT photo_reports_reason_length CHECK (char_length(reason) <= 500),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'resolved_deleted', 'resolved_dismissed')),
  resolved_by UUID REFERENCES users(id),
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_photo_reports_team_status ON photo_reports(team_id, status);
CREATE INDEX IF NOT EXISTS idx_photo_reports_photo_id ON photo_reports(photo_id);

ALTER TABLE photo_reports ENABLE ROW LEVEL SECURITY;

-- チームのアクティブメンバーなら報告可能
-- ・なりすまし防止のため reported_by は本人に限定
-- ・team_id 偽装防止のため photo_id と team_id の整合性を検証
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

-- 自分の報告は閲覧可能
DROP POLICY IF EXISTS "photo_reports_select_own" ON photo_reports;
CREATE POLICY "photo_reports_select_own" ON photo_reports
  FOR SELECT USING (reported_by = auth.uid());

-- 管理者（director / is_admin）は全報告を閲覧可能
DROP POLICY IF EXISTS "photo_reports_select_admin" ON photo_reports;
CREATE POLICY "photo_reports_select_admin" ON photo_reports
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM team_members
      WHERE team_members.team_id = photo_reports.team_id
        AND team_members.user_id = auth.uid()
        AND team_members.is_active = true
        AND (team_members.permission_group = 'director' OR team_members.is_admin = true)
    )
  );

-- 管理者（director / is_admin）は報告を更新（対応）可能
-- WITH CHECK を USING と同一条件で明示（更新後の行の team_id 差し替えを防止）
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
