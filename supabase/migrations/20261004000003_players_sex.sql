-- =====================================================================================
-- players に性別（sex）列を追加し、未ログイン（anon）が読める players の列を絞る（2026-10-04）
--
-- 目的:
--   1. 成長ダッシュボードの体力測定カードで、文部科学省 新体力テスト（6〜11歳）の項目別得点表
--      （男女で異なる）により記録を 10 点満点に換算し、レーダーチャートで表示するため、性別を保存する。
--   2. 既存の RLS players_select_public（20260502000006）は、公開試合（is_public かつ試合開始後）に出た選手の行を
--      ロール指定なしで許可しており、anon キーで REST を直接呼ぶと players の全列（生年月日・写真・性別など）が
--      読めてしまう。行の範囲（RLS）はそのままに、anon のテーブル権限を列単位に絞って子供の個人情報を守る。
--
-- 性別の仕様:
--   - 任意入力（NULL 可）。既存の選手は NULL のまま（未登録の選手は得点を出さず記録のみ表示する）。
--   - 値は 'male'（男子）/ 'female'（女子）のみ（src/lib/utils/player-options.ts の SEX_VALUES と一致）。
--   - 入力経路はフリガナ（name_kana、20260831000001）と同じ: メンバー管理の選手追加・編集（/api/teams/players）、
--     マイページの「お子さまの情報」（/api/users/children）。
--   - アプリのチーム公開ページ・招待フロー（参加前の選手一覧 API）は取得する列を明示しており、性別を含めない。
--
-- anon に許可する列（2026-10-04 にコードを全探索して決定）:
--   未ログインで players を読む経路は、公開試合 API（src/app/api/public/games/[gameId]/route.ts。
--   anon キーのクライアント）の埋め込みだけ:
--     game_lineups      → players!player_id(id, name, number, position)
--     player_game_stats → players!player_id(id, name, number)
--   公開ページ（/public/games/*、/public/teams/*）はこの API・/api/public/teams（players を読まない）を
--   fetch するだけで、Supabase を直接呼ばない。招待画面（/invite/[code]）の背番号重複チェックはログイン後
--   （authenticated）にのみ実行され、参加前の選手一覧は service_role の /api/teams/players を通す。
--   anon から呼ばれる RPC・players を参照するビューはない。
--   → id, name, number, position の 4 列だけを anon に許可する。
--   公開試合 API で players の列を増やすときは、ここに GRANT を追加すること（足りない列は permission denied になる）。
--   authenticated・service_role の権限は変更しない。
--
-- 冪等性: ADD COLUMN IF NOT EXISTS、REVOKE / GRANT はいずれも再実行可。
--   テーブル単位の SELECT を REVOKE すると、そのロールの列単位の SELECT 権限も一緒に取り消されるため、
--   再実行しても「REVOKE → 4 列だけ GRANT」の同じ状態になる。
--
-- 適用手順（本番）:
--   Supabase SQL Editor または apply_migration で本ファイルをそのまま実行する（冪等。再実行可）。
--   適用前に pg_policies で、anon に適用される他のポリシーが players の上記 4 列以外を参照していないか確認する
--   （参照していると、そのテーブルを anon で読んだときに permission denied になる）。
--   適用後に information_schema.columns で players.sex を、information_schema.column_privileges で
--   anon の players の SELECT 権限が 4 列だけであることを確認し、公開試合ページの表示を確かめること。
-- =====================================================================================

ALTER TABLE players ADD COLUMN IF NOT EXISTS sex TEXT
  CHECK (sex IN ('male', 'female'));

COMMENT ON COLUMN players.sex IS '性別（任意入力）。新体力テスト得点表の男女別換算に使う';

-- 未ログイン（anon）が読める players の列を、公開試合の表示に必要な列だけにする
REVOKE SELECT ON players FROM anon;
GRANT SELECT (id, name, number, position) ON players TO anon;
