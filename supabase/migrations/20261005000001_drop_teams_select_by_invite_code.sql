-- 招待コードからのチーム検索はサーバー側 API（service role）で行うため、
-- 誰でも全チームを読めるポリシーを削除する
DROP POLICY IF EXISTS "teams_select_by_invite_code" ON teams;
