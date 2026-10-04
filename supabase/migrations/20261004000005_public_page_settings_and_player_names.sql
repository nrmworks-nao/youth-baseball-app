-- =====================================================================================
-- 公開ページの設定列（teams）を本番にそろえ、未ログインで players / teams を読めるポリシーをなくす（2026-10-04）
--
-- 背景:
--   - teams.public_page_enabled / show_player_names / show_player_stats は 20260502000005 で追加する定義だったが、
--     本番には適用されていなかった（2026-10-04 確認）。そのため公開試合 API の teams の select がエラーになり、
--     設定画面のトグルも保存できていなかった。
--   - players_select_public（20260502000006）・teams_select_public（20260502000005）も本番には無い。
--     本番の公開試合 API は選手情報（players の埋め込み）とチームが空のまま返していた（2026-10-04 に確認）。
--
-- 方針:
--   - 公開ページの選手名・チーム設定は、公開試合 API（src/app/api/public/games/[gameId]/route.ts）と
--     公開チーム API（src/app/api/public/teams/[teamId]/route.ts）がサーバー側（service role）で取得する。
--     公開試合 API は、試合が公開（is_public）かつ進行中・終了で、チームの公開ページが有効なときだけ、
--     その試合の出場登録にいる選手の id・名前・背番号を返し、選手名を表示しない設定なら名前を返さない。
--   - 未ログイン（anon）で players / teams を読めるポリシーは置かない。置くと、選手名を表示しない設定でも
--     Supabase の REST を直接呼べば名前が読め、teams_select_public では teams の全列（招待コードなど）が読める。
--   - 公開設定の既定値は3列とも false（公開範囲を狭める側にそろえる。ユーザー決定）。
--     列が無い環境（本番）では既存チームも false で追加される。列が既にある環境では既定値だけを false にし、
--     既存行の値は変えない。
--   - anon の players の列単位 GRANT（20261004000003）は変更しない。ポリシーが無いため RLS で 0 行になる。
--     game_lineups / player_game_stats / game_play_by_play / games の公開 SELECT ポリシーは players を参照しない
--     （players_select_public は game_lineups・games を参照する側で、削除しても他のポリシーに影響しない）。
--
-- 冪等性: ADD COLUMN IF NOT EXISTS・SET DEFAULT・DROP POLICY IF EXISTS はいずれも再実行可。
--
-- 適用手順（本番）:
--   Supabase SQL Editor または apply_migration で本ファイルをそのまま実行する（冪等）。
--   アプリは teams のこの3列を select するため、コードを push する前に本番へ適用すること。
--   適用後、公開している試合のチームは設定画面で「公開ページ」をオンにするまで公開ページが表示されない
--   （既定値 false のため）。
-- =====================================================================================

BEGIN;

ALTER TABLE teams ADD COLUMN IF NOT EXISTS public_page_enabled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE teams ADD COLUMN IF NOT EXISTS show_player_names BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE teams ADD COLUMN IF NOT EXISTS show_player_stats BOOLEAN NOT NULL DEFAULT false;

-- 列が既にあった環境（20260502000005 を適用済み）の既定値も false にそろえる（既存行の値は変えない）
ALTER TABLE teams ALTER COLUMN public_page_enabled SET DEFAULT false;
ALTER TABLE teams ALTER COLUMN show_player_names SET DEFAULT false;
ALTER TABLE teams ALTER COLUMN show_player_stats SET DEFAULT false;

COMMENT ON COLUMN teams.public_page_enabled IS 'チームの公開ページ（未ログインで見られる試合結果・速報）を有効にするか';
COMMENT ON COLUMN teams.show_player_names IS '公開ページに選手名を表示するか（false なら背番号のみ。名前は公開 API が返さない）';
COMMENT ON COLUMN teams.show_player_stats IS '公開ページに個人成績を表示するか';

-- 公開ページの選手名はサーバー側 API で show_player_names に従って返すため、
-- 未ログインで players を読めるポリシーは使わない（本番には未適用だった）
DROP POLICY IF EXISTS "players_select_public" ON players;

-- チームの公開設定も公開 API がサーバー側で取得するため、未ログインで teams を読めるポリシーは使わない
-- （本番には未適用だった。残すと公開ページを有効にしたチームの全列が anon で読める）
DROP POLICY IF EXISTS "teams_select_public" ON teams;

COMMIT;
