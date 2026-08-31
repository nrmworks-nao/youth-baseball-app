-- ============================================================
-- チームカラー設定: teams.team_color を追加
--
-- 目的:
--   チームごとにアプリ全体の UI アクセント色（--primary / --ring 等）を
--   切り替えられるようにするため、チームカラーを保持するカラムを追加する。
--   デフォルトは現行のアクセント色である緑（#16a34a / Tailwind green-600 相当）。
--
-- セキュリティ:
--   値はクライアントで CSS カスタムプロパティとして DOM に流し込まれるため、
--   CSS インジェクションを防ぐ目的で 6 桁 HEX（#rrggbb）のみを許可する
--   CHECK 制約を設ける（アプリ側の isValidTeamColor と同一パターン）。
--
-- RLS:
--   参照: 既存の teams SELECT ポリシー（チームメンバー）
--   更新: 既存の teams_update_admin / teams_update_admin_vp の2本が permissive な
--         OR 条件として併存しており、実効的な書き込み権限は
--         director / vice_president / is_admin。
--         UI（設定画面のチームカラー欄）は director / is_admin に絞っているが、
--         DB 層では vice_president も更新できる点に注意。
--   → 列の追加のみで権限境界は変わらないため、新規ポリシーは不要
-- ============================================================

ALTER TABLE teams
  ADD COLUMN IF NOT EXISTS team_color TEXT NOT NULL DEFAULT '#16a34a';

-- 再実行時や過去に別経路で値が入っていた場合に備え、
-- 制約を張る前に不正値をデフォルト色へ正規化する（冪等）
UPDATE teams
SET team_color = '#16a34a'
WHERE team_color IS NULL
   OR team_color !~ '^#[0-9a-fA-F]{6}$';

-- 列が既に存在していた場合（ADD COLUMN IF NOT EXISTS がスキップされた場合）でも
-- 既定値と NOT NULL を保証する（冪等）
ALTER TABLE teams ALTER COLUMN team_color SET DEFAULT '#16a34a';
ALTER TABLE teams ALTER COLUMN team_color SET NOT NULL;

-- CHECK 制約（冪等: 既存なら張り直す）
ALTER TABLE teams DROP CONSTRAINT IF EXISTS teams_team_color_format;

ALTER TABLE teams
  ADD CONSTRAINT teams_team_color_format
  CHECK (team_color ~ '^#[0-9a-fA-F]{6}$');

COMMENT ON COLUMN teams.team_color IS 'チームカラー（#rrggbb の 6 桁 HEX）。UI のアクセント色（--primary / --ring 等）に反映される。既定値は #16a34a（緑）';
