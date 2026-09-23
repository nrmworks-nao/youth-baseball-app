-- ============================================================
-- ショップ商品追加リクエスト（product_requests テーブル）
--
-- 目的:
--   ユーザーが「この商品をショップに追加してほしい」をサイト管理者（team_members.is_admin）へ
--   伝えられるようにする。管理者は商品管理ページの「リクエスト」タブで承認・却下する
--   （承認後の商品登録は管理者が商品タブから手動で行う）。
--   リクエストはチーム単位（team_id）で管理する。
--
-- テーブル設計: bug_reports（20260923000001）と同じ構成。
--   requested_by は他の操作者カラム（created_by 等）と同じく ON DELETE を指定しない
--   （既定の RESTRICT）。PostgREST の埋め込みで制約名を指定できるよう明示的に命名する。
--   product_url は https:// で始まる URL のみ許可（javascript: 等のスキーム混入を DB でも防ぐ。
--   表示側でも https のみリンク化する）。
--
-- RLS 方針:
--   SELECT: 在籍中（is_active = TRUE）のチームメンバー
--   INSERT: 在籍中のチームメンバー（なりすまし防止のため requested_by = auth.uid() を要求）
--   UPDATE: 在籍中のサイト管理者（is_admin = TRUE）のみ。
--           WITH CHECK を USING と同一条件で明示（更新後の行の team_id 差し替えを防止）
--   DELETE: なし（リクエストの履歴は残す）
--
-- 適用手順（本番）: Supabase SQL Editor または Management API で本ファイルをそのまま実行する（冪等）。
-- ============================================================

BEGIN;

CREATE TABLE IF NOT EXISTS product_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  requested_by UUID NOT NULL CONSTRAINT product_requests_requested_by_fkey REFERENCES users(id),
  product_name TEXT NOT NULL CONSTRAINT product_requests_name_length CHECK (char_length(product_name) <= 200),
  product_url TEXT NOT NULL
    CONSTRAINT product_requests_url_length CHECK (char_length(product_url) <= 2000)
    CONSTRAINT product_requests_url_https CHECK (product_url LIKE 'https://%'),
  status TEXT NOT NULL DEFAULT 'pending'
    CONSTRAINT product_requests_status_check CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_product_requests_team ON product_requests(team_id, status);

COMMENT ON TABLE product_requests IS 'ショップ商品追加リクエスト（ユーザー → サイト管理者。チーム単位で管理）';
COMMENT ON COLUMN product_requests.product_url IS '商品ページの URL（https:// のみ。最大2000文字）';
COMMENT ON COLUMN product_requests.status IS 'pending = 未対応 / approved = 承認 / rejected = 却下';

ALTER TABLE product_requests ENABLE ROW LEVEL SECURITY;

-- SELECT: 在籍中のチームメンバー
DROP POLICY IF EXISTS "product_requests_select_team" ON product_requests;
CREATE POLICY "product_requests_select_team" ON product_requests
  FOR SELECT TO authenticated
  USING (
    team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
    )
  );

-- INSERT: 在籍中のチームメンバー（requested_by は本人に限定）
DROP POLICY IF EXISTS "product_requests_insert_member" ON product_requests;
CREATE POLICY "product_requests_insert_member" ON product_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    requested_by = auth.uid()
    AND team_id IN (
      SELECT team_id FROM team_members
      WHERE user_id = auth.uid()
        AND is_active = true
    )
  );

-- UPDATE: 在籍中のサイト管理者（is_admin）のみ
DROP POLICY IF EXISTS "product_requests_update_admin" ON product_requests;
CREATE POLICY "product_requests_update_admin" ON product_requests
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
  );

COMMIT;
