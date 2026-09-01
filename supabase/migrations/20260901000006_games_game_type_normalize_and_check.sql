-- games.game_type の非正規値を正規化し、CHECK 制約で再発を防ぐ
--
-- 背景:
--   アプリの GameType 型（src/types/index.ts）は 'practice' / 'tournament' / 'league' だが、
--   games.game_type には CHECK 制約がなく、SQL で直接登録された試合に
--   'practice_game'（本番1行）と 'official'（本番1行）が混入していた。
--   試合一覧（src/app/(main)/games/page.tsx）は GAME_TYPE_LABEL / GAME_TYPE_VARIANT の
--   3値マップと「練習試合」フィルタ（game_type === 'practice'）で判定するため、
--   'practice_game' の試合は種別バッジが空になり、フィルタにも一致しなかった。
--   ※ 'practice_game' はカレンダーの events.event_type では正規値だが、
--     games.game_type の語彙とは別物（books とは別テーブル・別語彙）。
--
-- 変換ルール:
--   - 'practice_game' → 'practice'（練習試合。意味は同一）
--   - 'official'      → 'tournament'（公式戦は UI 区分の「大会」として扱う。
--                        リーグ戦なら手動で 'league' に変更可能）
--   上記以外の想定外の値が存在する場合は制約追加が失敗して検知できる。
--
-- 冪等性: UPDATE は対象行がなければ何もしない。制約は DROP してから張り直す。
--   game_type は NOT NULL（デフォルト 'practice'）のため NULL 分岐は不要。
--
-- 適用手順（本番）: Supabase SQL Editor または Management API で本ファイルをそのまま実行する。

UPDATE games
SET game_type = 'practice'
WHERE game_type = 'practice_game';

UPDATE games
SET game_type = 'tournament'
WHERE game_type = 'official';

ALTER TABLE games DROP CONSTRAINT IF EXISTS games_game_type_check;

ALTER TABLE games
  ADD CONSTRAINT games_game_type_check
  CHECK (game_type IN ('practice', 'tournament', 'league'));
