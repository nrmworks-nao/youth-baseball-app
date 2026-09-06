-- games に試合開始時間 start_time を追加（F-GAME: 試合作成・編集画面の「試合開始時間」入力）
--
-- 背景:
--   games.game_date は DATE 型で日付のみを保持しており、集合・開始時刻を記録する場所がなかった。
--   試合作成・編集画面に <input type="time"> を追加し、任意項目として保存できるようにする。
--
-- 方針:
--   - TIME 型（タイムゾーンなし）。UI から "HH:MM" 形式で保存し、表示時は先頭5文字（HH:MM）を使う。
--   - NULL 許容（既存データ・未入力を許容）。デフォルト値・CHECK 制約は設けない。
--   - RLS ポリシーの変更は不要（games の既存ポリシーが列に依存しないため）。
--   - RLS は列単位の制御ができないため、この列は games_select_public / games_select_public_live
--     （is_public = true かつ in_progress / completed の試合）経由で anon にも露出する。開始時刻は
--     公開ページに表示して差し支えない情報（個人情報ではない）と判断した。
--
-- 適用手順（本番）: Supabase SQL Editor または Management API で本ファイルをそのまま実行する（冪等）。

ALTER TABLE games ADD COLUMN IF NOT EXISTS start_time TIME;

COMMENT ON COLUMN games.start_time IS '試合開始時間（任意。JST の壁時計時刻、HH:MM）';
