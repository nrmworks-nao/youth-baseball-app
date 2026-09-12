-- 試合登録の拡張: 大会名・試合別背番号
--
-- 背景:
--   - 大会（game_type = 'tournament'）の試合では大会名を残したい（試合詳細に表示）。
--   - 大会によって背番号が変わるため、試合ごとに「その試合で着けた背番号」を記録したい。
--     未設定（NULL）の場合は players.number をそのまま使う。
--
-- 方針:
--   - 列追加のみ（NULL 許容・デフォルトなし）。既存行への影響はない。
--   - RLS ポリシーは変更なし（games / game_lineups の既存ポリシーがそのまま適用される）。
--   - アプリ側は列が未適用の環境でも既存機能が動くよう、値があるときだけ列を送る
--     （src/lib/supabase/queries/games.ts / 試合登録・編集画面）。
--
-- 適用手順（本番）: Supabase SQL Editor または Management API で本ファイルをそのまま実行する（冪等）。
--   ※ 大会名・試合別背番号を入力して保存すると、列がない環境では PGRST204 で失敗するため、
--     デプロイ前に適用すること。

-- 大会名（game_type = 'tournament' のときに入力。他の種別では NULL）
ALTER TABLE games ADD COLUMN IF NOT EXISTS tournament_name TEXT;

COMMENT ON COLUMN games.tournament_name IS
  '大会名（試合種別が大会のときのみ入力。任意）';

-- 試合別背番号（NULL なら players.number を使う）
ALTER TABLE game_lineups ADD COLUMN IF NOT EXISTS game_number INTEGER;

COMMENT ON COLUMN game_lineups.game_number IS
  'この試合で着けた背番号（大会ごとに背番号が変わる場合に入力。NULL なら players.number を表示）';
