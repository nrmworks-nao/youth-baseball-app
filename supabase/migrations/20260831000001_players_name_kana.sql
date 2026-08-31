-- players にフリガナ（name_kana）列を追加する。
-- 選手名の読み仮名（任意入力・NULL 可）。選手追加・編集フォームで入力し、
-- メンバー管理の選手一覧・メンバー一覧・選手詳細で名前に添えて表示する。
--
-- 適用手順（本番）: Supabase SQL Editor または Management API で本ファイルをそのまま実行する（冪等）。

ALTER TABLE players ADD COLUMN IF NOT EXISTS name_kana TEXT;

COMMENT ON COLUMN players.name_kana IS '選手名のフリガナ（任意入力）';
