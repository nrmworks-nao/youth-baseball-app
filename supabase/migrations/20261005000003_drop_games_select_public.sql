-- 公開ページの games はサーバー側 API（service role）で取得するため、
-- 未ログインで公開試合の全列を読めるポリシーを削除する
--
-- games_select_public があると、チームの「公開ページ」（teams.public_page_enabled）がオフでも、
-- 試合状態にかかわらず is_public = true の試合の全列（メモ・共有トークンなど）を Supabase の API から
-- 直接読めてしまう（本番の定義は USING (is_public = true)）。
-- 公開ページ（試合結果・ライブ速報・チーム公開ページ）の試合は src/lib/supabase/public-game.ts /
-- public-team.ts が service role で、公開の条件（チームの公開ページ・試合の一般公開・進行中または終了）を
-- 確かめ、公開ページで使う列だけに絞って取得する。
--
-- games_select_public_live（is_public = true AND status = 'in_progress'）も同じ理由で削除する
-- （リポジトリの 20260502000005 では作成しているが、本番には存在しない。IF EXISTS なので本番では何もしない）。
--
-- ログインしたチームメンバー向けの games_select_team は変更しない。
-- （20261005000002 で削除した lineups / stats / pbp_select_public と同じ考え方）

BEGIN;

DROP POLICY IF EXISTS "games_select_public" ON games;
DROP POLICY IF EXISTS "games_select_public_live" ON games;

COMMIT;
