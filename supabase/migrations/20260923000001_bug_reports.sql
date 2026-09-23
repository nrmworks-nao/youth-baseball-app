-- ============================================================
-- バグ報告（bug_reports テーブル）
--
-- 目的:
--   ユーザーがアプリの不具合をサイト管理者（team_members.is_admin）へ報告し、
--   管理者が対応後に「修正済み」へ変更できるようにする。
--   報告はチーム単位（team_id）で管理する。
--
-- テーブル設計: photo_reports（20260810000002）と同じ構成
--   （team_id / reported_by / status / fixed_by / fixed_at）。
--   reported_by / fixed_by は他の操作者カラム（created_by 等）と同じく
--   ON DELETE を指定しない（既定の RESTRICT。履歴を持つ行の操作者は削除しない運用）。
--   users への FK が 2 本あるため、PostgREST の埋め込みで
--   users!bug_reports_reported_by_fkey のように制約名で指定できるよう明示的に命名する。
--
-- RLS 方針:
--   SELECT: 在籍中（is_active = TRUE）のチームメンバー
--   INSERT: 在籍中のチームメンバー（なりすまし防止のため reported_by = auth.uid() を要求）
--   UPDATE: 在籍中のサイト管理者（is_admin = TRUE）のみ。
--           WITH CHECK を USING と同一条件で明示（更新後の行の team_id 差し替えを防止）し、
--           さらに fixed_by は NULL か本人（auth.uid()）に限定する
--           （管理者が他人の ID を「修正した人」として記録できないようにする）
--   DELETE: なし（報告の履歴は残す）
--
-- 適用手順（本番）: Supabase SQL Editor または Management API で本ファイルをそのまま実行する（冪等）。
-- ============================================================

BEGIN;

CREATE TABLE IF NOT EXISTS bug_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  reported_by UUID NOT NULL CONSTRAINT bug_reports_reported_by_fkey REFERENCES users(id),
  description TEXT NOT NULL CONSTRAINT bug_reports_desc_length CHECK (char_length(description) <= 2000),
  status TEXT NOT NULL DEFAULT 'open' CONSTRAINT bug_reports_status_check CHECK (status IN ('open', 'fixed')),
  fixed_by UUID CONSTRAINT bug_reports_fixed_by_fkey REFERENCES users(id),
  fixed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_bug_reports_team_status ON bug_reports(team_id, status);

COMMENT ON TABLE bug_reports IS 'バグ報告（ユーザー → サイト管理者。チーム単位で管理）';
COMMENT ON COLUMN bug_reports.description IS '不具合の内容（最大2000文字）';
COMMENT ON COLUMN bug_reports.status IS 'open = 未対応 / fixed = 修正済み';
COMMENT ON COLUMN bug_reports.fixed_by IS '修正済みにしたサイト管理者';

ALTER TABLE bug_reports ENABLE ROW LEVEL SECURITY;

-- SELECT: 在籍中のチームメンバー
DROP POLICY IF EXISTS "bug_reports_select_team" ON bug_reports;
CREATE POLICY "bug_reports_select_team" ON bug_reports
  FOR SELECT TO authenticated
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
    )
  );

-- INSERT: 在籍中のチームメンバー（reported_by は本人に限定）
DROP POLICY IF EXISTS "bug_reports_insert_member" ON bug_reports;
CREATE POLICY "bug_reports_insert_member" ON bug_reports
  FOR INSERT TO authenticated
  WITH CHECK (
    reported_by = auth.uid()
    AND team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
    )
  );

-- UPDATE: 在籍中のサイト管理者（is_admin）のみ。fixed_by は NULL か本人に限定
DROP POLICY IF EXISTS "bug_reports_update_admin" ON bug_reports;
CREATE POLICY "bug_reports_update_admin" ON bug_reports
  FOR UPDATE TO authenticated
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND is_admin = true
    )
  )
  WITH CHECK (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
        AND is_admin = true
    )
    AND (fixed_by IS NULL OR fixed_by = auth.uid())
  );

COMMIT;
