-- ============================================================
-- F-RANK-002: 監督によるランキング指標の非表示設定
-- teams.ranking_config (JSONB) を追加する。
-- 構造: {"hidden_metrics": ["sprint_50m", ...]}
--   hidden_metrics: ランキングページで非表示にする指標キーの配列
--   デフォルトは空オブジェクト（全指標表示）
--
-- RLS:
--   読み取り: 既存の teams_select_member（チームメンバー全員）
--   更新:     既存の teams_update_admin / teams_update_admin_vp
--             （director / vice_president / is_admin）
--   → 新規ポリシーの追加は不要
-- ============================================================

ALTER TABLE teams ADD COLUMN IF NOT EXISTS ranking_config JSONB NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN teams.ranking_config IS 'ランキング表示設定。hidden_metrics: 非表示にする指標キーの配列（子供のモチベーション配慮のため監督が設定可能）';
