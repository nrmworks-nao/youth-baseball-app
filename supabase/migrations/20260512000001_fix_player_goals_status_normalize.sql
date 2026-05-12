-- ============================================================
-- player_goals.status の正規化と CHECK 制約追加
-- ============================================================
-- 背景:
--   要件定義書 v3.0（line 871）と TypeScript 型 GoalStatus は
--   active / achieved / expired / cancelled を正とするが、
--   CHECK 制約が無かったため一部 seed データに 'in_progress' が
--   混入していた。型・新規作成コード・UI 設定すべてが 'active'
--   を前提としているため、'in_progress' を 'active' に統一し、
--   再発防止として CHECK 制約を追加する。

-- 1) 既存データの正規化: in_progress → active
UPDATE player_goals
SET status = 'active',
    updated_at = now()
WHERE status = 'in_progress';

-- 2) 仕様外の値が紛れ込まないよう CHECK 制約を追加
ALTER TABLE player_goals
  ADD CONSTRAINT player_goals_status_check
  CHECK (status IN ('active', 'achieved', 'expired', 'cancelled'));
