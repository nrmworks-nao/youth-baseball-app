-- 公開試合の出場登録・選手成績・プレー記録を、未ログイン（anon）で直接読めるポリシーを削除する
--
-- これらがあると、チームの「個人成績を表示」（teams.show_player_stats）がオフでも、Supabase の API を
-- 直接呼べば公開試合の個人成績（打撃・投手成績、打席ごとの結果）が読めてしまう。
-- 公開ページのデータは公開試合 API（/api/public/games/[gameId]、src/lib/supabase/public-game.ts）が
-- service role で取得し、公開の条件（試合の一般公開・進行中または終了・チームの公開ページ）と
-- チームの公開設定（選手名・個人成績）に従って絞ってから返すため、これらのポリシーは使わない。
-- （20261004000005 で削除した players_select_public / teams_select_public と同じ考え方）
--
-- 試合（games）の公開ポリシー（games_select_public / games_select_public_live）は変更しない。
-- （→ 20261005000003 で削除している）
-- ログインしたチームメンバー向けの SELECT ポリシーも変更しない。

BEGIN;

DROP POLICY IF EXISTS "lineups_select_public" ON game_lineups;
DROP POLICY IF EXISTS "stats_select_public" ON player_game_stats;
DROP POLICY IF EXISTS "pbp_select_public" ON game_play_by_play;

COMMIT;
