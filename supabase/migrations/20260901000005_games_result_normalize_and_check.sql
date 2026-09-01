-- games.result の不正値 'loss' を正規値 'lose' に修正し、CHECK 制約で再発を防ぐ
--
-- 背景:
--   アプリの GameResult 型（src/types/index.ts）は 'win' / 'lose' / 'draw' だが、
--   games.result には CHECK 制約がなく（status には games_status_check がある）、
--   SQL で直接登録された試合に 'loss' が混入していた（本番で1行確認）。
--   試合一覧（src/app/(main)/games/page.tsx）の勝敗サマリーは
--   result === 'lose' で数えるため、'loss' の試合は「0敗」のまま集計されず、
--   「0勝 0敗 0引分」と表示されていた。
--
-- 対応:
--   1. 'loss' を 'lose' へ正規化（既知の不正値はこの1種のみ。
--      それ以外の想定外の値が存在する場合は制約追加が失敗して検知できる）
--   2. status と同様の CHECK 制約を追加し、今後の不正値混入を DB 層で防ぐ
--      （NULL は「結果未登録」の正常値として許容する）
--
-- 冪等性: UPDATE は対象行がなければ何もしない。制約は DROP してから張り直す。
--
-- 適用手順（本番）: Supabase SQL Editor または Management API で本ファイルをそのまま実行する。

UPDATE games
SET result = 'lose'
WHERE result = 'loss';

ALTER TABLE games DROP CONSTRAINT IF EXISTS games_result_check;

ALTER TABLE games
  ADD CONSTRAINT games_result_check
  CHECK (result IS NULL OR result IN ('win', 'lose', 'draw'));
